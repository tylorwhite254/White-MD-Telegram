const test = require('node:test')
const assert = require('node:assert/strict')
const { reconnectDelay, watchdogAction, silentDeathAction, decryptFailureAction, sendFailureAction } = require('../src/lib/stability')
const { resolvePublicBase } = require('../src/lib/hosting')

test('the first drops reconnect within 1s, long outages wait at most 30s', () => {
  assert.equal(reconnectDelay(0), 500)
  assert.equal(reconnectDelay(2), 500)
  assert.equal(reconnectDelay(3), 2000)
  assert.equal(reconnectDelay(50), 30000)
})

test('a just-accepted pairing code reconnects at once, a session conflict waits longer', () => {
  assert.equal(reconnectDelay(4, { restartRequired: true }), 500)
  assert.equal(reconnectDelay(0, { conflict: true }), 8000)
})

test('watchdog leaves an unpaired or online bot alone', () => {
  assert.equal(watchdogAction({ linked: false, online: false, offlineMs: 9e9, sinceLastForceMs: 9e9 }), 'ok')
  assert.equal(watchdogAction({ linked: true, online: true, offlineMs: 0, sinceLastForceMs: 9e9 }), 'ok')
})

test('watchdog forces a reconnect after 3 minutes offline and a clean restart after 15', () => {
  assert.equal(watchdogAction({ linked: true, online: false, offlineMs: 60000, sinceLastForceMs: 9e9 }), 'ok')
  assert.equal(watchdogAction({ linked: true, online: false, offlineMs: 4 * 60000, sinceLastForceMs: 9e9 }), 'force-reconnect')
  assert.equal(watchdogAction({ linked: true, online: false, offlineMs: 4 * 60000, sinceLastForceMs: 30000 }), 'ok')
  assert.equal(watchdogAction({ linked: true, online: false, offlineMs: 16 * 60000, sinceLastForceMs: 1000 }), 'restart-process')
})

test('Railway public domain is used for the pairing page address', () => {
  assert.equal(resolvePublicBase({ RAILWAY_PUBLIC_DOMAIN: 'white-md.up.railway.app' }, 8080), 'https://white-md.up.railway.app')
})

test('a ready bot silent for 5 minutes gets probed, two failed probes reconnect it', () => {
  assert.equal(silentDeathAction({ linked: true, online: true, silenceMs: 60000 }), 'ok')
  assert.equal(silentDeathAction({ linked: true, online: true, silenceMs: 6 * 60000 }), 'probe')
  assert.equal(silentDeathAction({ linked: true, online: true, silenceMs: 6 * 60000, probeFailures: 1 }), 'probe')
  assert.equal(silentDeathAction({ linked: true, online: true, silenceMs: 6 * 60000, probeFailures: 2 }), 'force-reconnect')
  assert.equal(silentDeathAction({ linked: false, online: true, silenceMs: 60 * 60000, probeFailures: 5 }), 'ok')
  assert.equal(silentDeathAction({ linked: true, online: false, silenceMs: 60 * 60000, probeFailures: 5 }), 'ok')
})

test('index probes a silent-but-ready socket and force-reconnects it', () => {
  const fs = require('node:fs')
  const source = fs.readFileSync(require('node:path').join(__dirname, '..', 'src', 'index.js'), 'utf8')
  assert.match(source, /silentDeathAction/)
  assert.match(source, /xmlns: 'w:p'/)
  assert.match(source, /forceFreshConnection/)
})

test('probe success cannot mask dead inbound flow: long inbound silence reconnects', () => {
  // Probes keep passing (probeFailures 0) but nothing has arrived for an hour.
  assert.equal(silentDeathAction({ linked: true, online: true, silenceMs: 61 * 60000, inboundSilenceMs: 61 * 60000, probeFailures: 0 }), 'reconnect-inbound-silence')
  assert.equal(silentDeathAction({ linked: true, online: true, silenceMs: 30 * 60000, inboundSilenceMs: 30 * 60000, probeFailures: 0 }), 'probe')
  // 0 disables the inbound-silence reconnect.
  assert.equal(silentDeathAction({ linked: true, online: true, silenceMs: 600 * 60000, inboundSilenceMs: 600 * 60000, inboundReconnectAfterMs: 0 }), 'probe')
  // Failed probes still win, and an unlinked bot is never touched.
  assert.equal(silentDeathAction({ linked: true, online: true, silenceMs: 61 * 60000, inboundSilenceMs: 61 * 60000, probeFailures: 2 }), 'force-reconnect')
  assert.equal(silentDeathAction({ linked: false, online: true, silenceMs: 61 * 60000, inboundSilenceMs: 61 * 60000 }), 'ok')
})

test('a run of decrypt failures forces one reconnect, then cools down', () => {
  assert.equal(decryptFailureAction({ failures: 7 }), 'ok')
  assert.equal(decryptFailureAction({ failures: 8 }), 'force-reconnect')
  assert.equal(decryptFailureAction({ failures: 40, sinceLastForceMs: 60000 }), 'warn')
  assert.equal(decryptFailureAction({ failures: 40, sinceLastForceMs: 31 * 60000 }), 'force-reconnect')
})

test('a run of send failures forces one reconnect, then cools down', () => {
  assert.equal(sendFailureAction({ consecutiveFailures: 4 }), 'ok')
  assert.equal(sendFailureAction({ consecutiveFailures: 5 }), 'force-reconnect')
  assert.equal(sendFailureAction({ consecutiveFailures: 20, sinceLastForceMs: 60000 }), 'warn')
  assert.equal(sendFailureAction({ consecutiveFailures: 20, sinceLastForceMs: 11 * 60000 }), 'force-reconnect')
})

test('index wires inbound-silence, decrypt and send-failure recovery plus heartbeat', () => {
  const fs = require('node:fs')
  const source = fs.readFileSync(require('node:path').join(__dirname, '..', 'src', 'index.js'), 'utf8')
  // Silence clock must not include lastProbeOkAt any more.
  assert.doesNotMatch(source, /Math\.max\(lastInboundAt, lastOpenAt, lastProbeOkAt\)/)
  assert.match(source, /INBOUND_SILENCE_RECONNECT_MS/)
  assert.match(source, /reconnect-inbound-silence/)
  assert.match(source, /decryptFailureAction/)
  assert.match(source, /sendFailureAction/)
  assert.match(source, /\[HEARTBEAT\]/)
  assert.match(source, /case 'health':/)
  // Probe cannot latch probeInFlight on a synchronous throw.
  assert.match(source, /Promise\.resolve\(\)\.then\(\(\) => probing\.query/)
})

test('auth state does not cache missing signal keys', async () => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const { useSafeMultiFileAuthState } = require('../src/lib/auth-state')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitemd-auth-'))
  try {
    const { state } = await useSafeMultiFileAuthState(dir)
    const before = await state.keys.get('session', ['123.1'])
    assert.equal(before['123.1'], null)
    // Key appears on disk afterwards (retry receipt / other writer).
    fs.writeFileSync(path.join(dir, 'session-123.1.json'), JSON.stringify({ fresh: true }))
    const after = await state.keys.get('session', ['123.1'])
    assert.deepEqual(after['123.1'], { fresh: true })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
