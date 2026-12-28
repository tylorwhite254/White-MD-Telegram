const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Readable, Writable } = require('node:stream')
const { askTelegramSetup, loadSetup } = require('../src/lib/startup-setup')
const { readLocalIndex, writeLocalIndex } = require('../src/lib/local-index')
const { EventEmitter } = require('node:events')
const { watchChild } = require('../src/lib/child-recovery')
const fakeToken = '123456789:' + 'A'.repeat(30) // Deliberately fake; never sent anywhere.
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitemd-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('first run immediately asks for token and admin ID, validates, and privately persists them', async (t) => {
  const env = { DATA_DIR: fixture(t) }
  let text = ''
  const output = new Writable({ write(chunk, _encoding, done) { text += chunk; done() } })
  const pending = askTelegramSetup({ env, output, input: Readable.from(['bad\n', fakeToken+'\n', 'bad\n', '123, 456\n']) })
  assert.match(text, /Enter Telegram Bot Token:/)
  await pending
  assert.match(text, /Enter Telegram Admin ID/)
  assert.equal(env.TELEGRAM_BOT_TOKEN, fakeToken)
  assert.equal(env.TELEGRAM_ADMIN_IDS, '123,456')
  assert.equal(text.includes(fakeToken), false)
  assert.equal(fs.statSync(path.join(env.DATA_DIR, 'telegram-setup.json')).mode & 0o777, 0o600)
  const next = { DATA_DIR: env.DATA_DIR }
  loadSetup(next)
  assert.equal(next.TELEGRAM_BOT_TOKEN, fakeToken)
  assert.equal(next.TELEGRAM_ADMIN_IDS, '123,456')
  await askTelegramSetup({ env: next, output: new Writable({ write(chunk, _enc, done) { assert.doesNotMatch(String(chunk), /Enter Telegram/); done() } }), input: Readable.from([]) })
})
test('valid Startup settings and singular admin ID are reused without a prompt', async (t) => {
  const env = { DATA_DIR: fixture(t), TELEGRAM_BOT_TOKEN: fakeToken, TELEGRAM_ADMIN_ID: '123' }
  await askTelegramSetup({ env, input: Readable.from([]), output: new Writable({ write(chunk, _enc, done) { assert.doesNotMatch(String(chunk), /Enter Telegram/); done() } }) })
  assert.equal(env.TELEGRAM_ADMIN_IDS, '123')
})
test('closed console fails with setup code, rather than starting without credentials', async (t) => {
  await assert.rejects(askTelegramSetup({ env: { DATA_DIR: fixture(t) }, input: Readable.from([]), output: new Writable({ write(_c,_e,done) { done() } }) }), (e) => e.code === 78)
})
test('local session ownership and paired records survive a restart without Telegram', (t) => {
  const file = path.join(fixture(t), 'telegram-index.json')
  const db = { version: 1, sessions: { '254700000000': { owner: '123', pairedAt: 1234 } }, users: { '123': { name: 'Test' } }, admins: [], restrictedPhones: [], settings: { pairingOpen: true } }
  writeLocalIndex(file, db)
  assert.deepEqual(readLocalIndex(file, {}), db)
  fs.writeFileSync(file, '{broken')
  const fallback = { sessions: {} }
  assert.equal(readLocalIndex(file, fallback), fallback)
})
function recovery() {
  const child = new EventEmitter()
  let online = true, restarted = 0, failures = 0, cleared = 0
  const timers = []
  const cancel = watchChild(child, {
    active: () => online, restart: () => restarted++, delay: () => 800, onFailure: () => failures++,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length }, clearTimer: () => cleared++
  })
  return { child, timers, cancel, stop: () => { online = false }, stats: () => ({ restarted, failures, cleared }) }
}
test('crash or spawn error schedules exactly one restart and keeps retrying with each replacement', () => {
  for (let attempt = 0; attempt < 20; attempt++) {
    const r = recovery()
    r.child.emit('error', new Error('spawn failed'))
    r.child.emit('exit', 1)
    assert.equal(r.timers.length, 1)
    assert.equal(r.timers[0].ms, 800)
    r.timers[0].fn()
    assert.deepEqual(r.stats(), { restarted: 1, failures: 1, cleared: 0 })
  }
})
test('intentional stop or session replacement cancels pending resurrection', () => {
  const r = recovery()
  r.child.emit('exit', 1)
  r.stop(); r.cancel(); r.timers[0].fn()
  assert.deepEqual(r.stats(), { restarted: 0, failures: 1, cleared: 1 })
})
