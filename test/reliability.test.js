const test = require('node:test')
const assert = require('node:assert/strict')
const { createTtlCache, createMessageStore, createThrottle, createGroupCache, createChatQueue, isRateLimitError, isDecryptFailure } = require('../src/lib/reliability')
const { conflictDelay } = require('../src/lib/stability')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('cache entries expire and the oldest is dropped when full', () => {
  let now = 0
  const cache = createTtlCache({ ttlMs: 1000, max: 2, now: () => now })
  cache.set('a', 1); cache.set('b', 2); cache.set('c', 3)
  assert.equal(cache.get('a'), undefined)
  assert.equal(cache.get('c'), 3)
  now = 1000
  assert.equal(cache.get('c'), undefined)
})

test('a sent message can be found again for a resend, also under another chat id', () => {
  const store = createMessageStore({ max: 2 })
  store.remember({ key: { remoteJid: '1@s.whatsapp.net', id: 'A' }, message: { conversation: 'hi' } })
  assert.deepEqual(store.get({ remoteJid: '1@s.whatsapp.net', id: 'A' }), { conversation: 'hi' })
  assert.deepEqual(store.get({ remoteJid: '99@lid', id: 'A' }), { conversation: 'hi' })
  assert.equal(store.get({ remoteJid: '1@s.whatsapp.net', id: 'missing' }), undefined)
  store.remember({ key: { remoteJid: 'x', id: 'B' }, message: { conversation: 'b' } })
  store.remember({ key: { remoteJid: 'x', id: 'C' }, message: { conversation: 'c' } })
  assert.equal(store.get({ remoteJid: '1@s.whatsapp.net', id: 'A' }), undefined)
})

test('typing signals are limited to one per chat per window', () => {
  let now = 0
  const throttle = createThrottle(10000, { now: () => now })
  assert.equal(throttle.allow('chat'), true)
  assert.equal(throttle.allow('chat'), false)
  assert.equal(throttle.allow('other'), true)
  now = 10000
  assert.equal(throttle.allow('chat'), true)
})

test('group details are fetched once, shared by simultaneous lookups, and refetched after a change', async () => {
  const cache = createGroupCache()
  let calls = 0
  const fetch = async (jid) => { calls += 1; await sleep(5); return { id: jid, n: calls } }
  const [a, b] = await Promise.all([cache.get('g', fetch), cache.get('g', fetch)])
  assert.equal(calls, 1)
  assert.equal(a, b)
  await cache.get('g', fetch)
  assert.equal(calls, 1)
  cache.invalidate('g')
  assert.equal((await cache.get('g', fetch)).n, 2)
})

test('a failed group lookup is not cached', async () => {
  const cache = createGroupCache()
  await assert.rejects(cache.get('g', async () => { throw new Error('rate-overlimit') }))
  assert.deepEqual(await cache.get('g', async () => ({ id: 'g' })), { id: 'g' })
})

test('one chat keeps its order while a slow chat does not delay another', async () => {
  const queue = createChatQueue({ timeoutMs: 1000 })
  const order = []
  queue.run('slow', async () => { await sleep(60); order.push('slow-1') })
  queue.run('slow', async () => { order.push('slow-2') })
  await queue.run('fast', async () => { order.push('fast-1') })
  assert.deepEqual(order, ['fast-1'])
  await sleep(100)
  assert.deepEqual(order, ['fast-1', 'slow-1', 'slow-2'])
  assert.equal(queue.size, 0)
})

test('a stuck command stops blocking its chat after the time limit, and errors do not break the queue', async () => {
  const timedOut = []
  const errors = []
  const queue = createChatQueue({ timeoutMs: 20, onTimeout: (k) => timedOut.push(k), onError: (e) => errors.push(e.message) })
  const done = []
  queue.run('chat', () => new Promise(() => {}))
  queue.run('chat', async () => { throw new Error('boom') })
  await queue.run('chat', async () => { done.push('next') })
  assert.deepEqual(timedOut, ['chat'])
  assert.deepEqual(errors, ['boom'])
  assert.deepEqual(done, ['next'])
})

test('rate limit and unreadable-message detection', () => {
  assert.equal(isRateLimitError(new Error('rate-overlimit')), true)
  assert.equal(isRateLimitError({ output: { statusCode: 429 } }), true)
  assert.equal(isRateLimitError(new Error('Connection Closed')), false)
  assert.equal(isDecryptFailure({ key: {}, messageStubType: 2 }), true)
  assert.equal(isDecryptFailure({ key: {}, message: { conversation: 'x' } }), false)
})

test('a login that is open elsewhere is retried a few times, then only every 5 minutes', () => {
  assert.equal(conflictDelay(1), 8000)
  assert.equal(conflictDelay(2), 16000)
  assert.equal(conflictDelay(3), 30000)
  assert.equal(conflictDelay(4), 300000)
  assert.equal(conflictDelay(20), 300000)
})
