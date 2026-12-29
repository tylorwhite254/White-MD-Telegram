'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createChatQueue, createGroupCache, withTimeout } = require('../src/lib/reliability')
const { reconnectDelay, watchdogAction } = require('../src/lib/stability')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function loadFreshStorage(tmpDir) {
  process.env.DATA_DIR = tmpDir
  delete process.env.AUTH_DIR
  const storagePath = require.resolve('../src/lib/storage')
  delete require.cache[storagePath]
  return require(storagePath)
}

test('cached JSON reads return clones and still pick up external edits', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitemd-fast-'))
  try {
    const storage = loadFreshStorage(tmpDir)
    const file = storage.dataPath('bot_settings.json')
    storage.writeJsonAtomic(file, { prefix: '.', autoType: true })
    const first = storage.readJsonSafe(file)
    first.prefix = 'MUTATED'
    first.injected = true
    // Mutating a loaded object must not poison the cache for the next reader.
    assert.deepEqual(storage.readJsonSafe(file), { prefix: '.', autoType: true })
    // An edit made outside the process is picked up (stat key changes).
    fs.writeFileSync(file, JSON.stringify({ prefix: '!', autoType: false, extra: 'changed' }))
    assert.deepEqual(storage.readJsonSafe(file), { prefix: '!', autoType: false, extra: 'changed' })
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('a hung group lookup times out for the caller and caches the late answer', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const cache = createGroupCache({ timeoutMs: 20 })
  await assert.rejects(cache.get('g@g.us', async () => { await gate; return { id: 'g@g.us' } }), /timed out/)
  release()
  await sleep(10)
  // The late answer landed in the cache, so the next command is instant.
  assert.deepEqual(await cache.get('g@g.us', async () => { throw new Error('must not fetch') }), { id: 'g@g.us' })
})

test('withTimeout rejects a hung operation and passes through a fast one', async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 15, 'Lookup'), /Lookup timed out/)
  assert.equal(await withTimeout(Promise.resolve(42), 1000, 'Lookup'), 42)
})

test('a stuck command releases its chat quickly while other chats keep flowing', async () => {
  const queue = createChatQueue({ timeoutMs: 25 })
  const done = []
  queue.run('stuck', () => new Promise(() => {}))
  queue.run('stuck', async () => { done.push('stuck-next') })
  await queue.run('other', async () => { done.push('other') })
  assert.deepEqual(done, ['other'])
  await sleep(60)
  assert.deepEqual(done, ['other', 'stuck-next'])
})

test('reconnects and the offline watchdog react fast, conflicts still back off', () => {
  assert.equal(reconnectDelay(0), 500)
  assert.equal(reconnectDelay(0, { conflict: true }), 8000)
  assert.equal(watchdogAction({ linked: true, online: false, offlineMs: 2 * 60000, sinceLastForceMs: 9e9 }), 'force-reconnect')
  assert.equal(watchdogAction({ linked: true, online: false, offlineMs: 10 * 60000, sinceLastForceMs: 1000 }), 'restart-process')
})

test('hot paths do not block the reply on background work', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  // Presence, enrollment, anti-delete/view-once and status work run behind replies.
  assert.ok(source.includes("socket.sendPresenceUpdate(kind, jid).catch"))
  assert.ok(!source.includes("await socket.sendPresenceUpdate('composing', jid)\n      setTimeout"))
  assert.ok(source.includes('autoEnrollPrivateContact(message, jid)\n      .catch'))
  assert.ok(source.includes('processProtectedMessage(message).catch'))
  assert.ok(!source.includes('await processProtectedMessage(message)'))
  // Menu/settings/image lookups are cached, queue releases a stuck chat in 25s.
  assert.ok(source.includes('menuCache'))
  assert.ok(source.includes('readMenuImage'))
  assert.ok(source.includes('COMMAND_QUEUE_TIMEOUT_MS || 25000'))
  // Ping is a static card by default; the 12-frame video is opt-in.
  assert.ok(source.includes("PING_ANIMATED"))
  assert.ok(!source.includes('buildPingCard(latency, BOT_NAME, { animated: true })'))
  // A built-in command error answers the user instead of failing silently.
  assert.ok(source.includes('Something went wrong handling that'))
  // Init queries get 60s so fetchProps does not 408 into a half-open socket;
  // sends still time out separately at 30s.
  assert.ok(source.includes('DEFAULT_QUERY_TIMEOUT_MS || 60000'))
})
