'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { silentDeathAction } = require('../src/lib/stability')
const { createChatQueue } = require('../src/lib/reliability')
const { createSingleFlight, disposeSocket } = require('../src/lib/connection-guard')

test('presence events cannot mask a dead message path', () => {
  // Events arrived 1 minute ago (silenceMs small, probes fine) but no real
  // message for 31 minutes: zombie socket, force a fresh connection.
  assert.equal(silentDeathAction({
    linked: true, online: true, silenceMs: 60000, inboundSilenceMs: 60000,
    messageSilenceMs: 31 * 60000, messageReconnectAfterMs: 30 * 60000, probeFailures: 0
  }), 'reconnect-message-silence')
  // Recent message: healthy even if events are quiet.
  assert.equal(silentDeathAction({
    linked: true, online: true, silenceMs: 60000, inboundSilenceMs: 60000,
    messageSilenceMs: 60000, messageReconnectAfterMs: 30 * 60000
  }), 'ok')
  // 0 disables, unlinked/offline never touched.
  assert.equal(silentDeathAction({
    linked: true, online: true, silenceMs: 60000, inboundSilenceMs: 60000,
    messageSilenceMs: 999 * 60000, messageReconnectAfterMs: 0
  }), 'ok')
  assert.equal(silentDeathAction({
    linked: false, online: true, silenceMs: 60000,
    messageSilenceMs: 999 * 60000, messageReconnectAfterMs: 30 * 60000
  }), 'ok')
})

test('connect is single-flight: concurrent callers share one attempt', async () => {
  let calls = 0
  const connect = createSingleFlight(async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return calls })
  const [a, b, c] = await Promise.all([connect(), connect(), connect()])
  assert.equal(calls, 1)
  assert.deepEqual([a, b, c], [1, 1, 1])
  await connect()
  assert.equal(calls, 2)
})

test('disposeSocket removes listeners and closes the socket', () => {
  const seen = []
  disposeSocket({
    ev: { removeAllListeners: () => seen.push('listeners') },
    ws: { close: () => seen.push('ws') },
    end: () => seen.push('end')
  })
  assert.deepEqual(seen, ['listeners', 'ws', 'end'])
  disposeSocket(null)
  disposeSocket({})
})

test('chat queue drops past the per-chat cap instead of growing forever', async () => {
  let dropped = 0
  const queue = createChatQueue({ timeoutMs: 50, maxPendingPerChat: 2, onDrop: () => dropped++ })
  const hang = () => new Promise(() => {})
  queue.run('a', hang); queue.run('a', hang); queue.run('a', hang)
  assert.equal(dropped, 1)
  queue.run('b', hang)
  assert.equal(dropped, 1)
})

test('index wires single-flight connect, disposal, message clock and send timeout', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8')
  assert.match(source, /createSingleFlight\(connectToWhatsAppOnce\)/)
  assert.match(source, /disposeSocket\(oldSocket\)/)
  assert.match(source, /MESSAGE_SILENCE_RECONNECT_MS/)
  assert.match(source, /reconnect-message-silence/)
  assert.match(source, /SEND_TIMEOUT_MS/)
  assert.match(source, /\[DISCONNECT\] code=/)
  // Only notify/non-fromMe/non-status messages reset the zombie clock.
  assert.match(source, /type === 'notify'/)
})

test('managers treat a zombie child as unresponsive, not just HTTP failures', () => {
  for (const file of ['manager.js', 'telegram-manager.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8')
    assert.match(source, /zombie socket/, file)
    assert.match(source, /lastMessageSecondsAgo/, file)
    assert.match(source, /everConnected/, file)
  }
})
