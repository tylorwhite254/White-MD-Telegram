const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const source = fs.readFileSync(path.join(__dirname, '../src/telegram-manager.js'), 'utf8')
test('hung WhatsApp child is replaced after three failed health checks, preserving session files', async () => {
  let check
  const kills = []
  const delayed = []
  const child = { phone: '254700000000', startedAt: 0, proc: { exitCode: null, signalCode: null, kill: (signal) => kills.push(signal) } }
  const procs = new Map([[child.phone, child]])
  let failing = true
  const context = {
    procs, shuttingDown: false,
    childJson: async () => { if (failing) throw new Error('offline'); return { status: 200 } },
    setInterval: (fn) => { check = fn; return { unref() {} } },
    setTimeout: (fn) => { delayed.push(fn); return { unref() {} } },
    console: { warn() {} },
    Date: { now: () => 500000 },
  }
  const code = source.slice(source.indexOf('let checkingChildren = false'), source.indexOf('// Small web endpoint'))
  vm.runInNewContext(code, context)
  await check(); await check()
  assert.deepEqual(kills, [])
  failing = false; await check()
  assert.equal(child.watchdogFailures, 0)
  failing = true; await check(); await check(); await check()
  assert.deepEqual(kills, ['SIGTERM'])
  delayed[0]()
  assert.deepEqual(kills, ['SIGTERM', 'SIGKILL'])
  context.shuttingDown = true
  await check()
  assert.deepEqual(kills, ['SIGTERM', 'SIGKILL'])
  assert.equal(procs.get(child.phone), child)
})
test('local paired WhatsApp sessions start before the first Telegram request', async () => {
  const events = []
  const phone = '254700000000'
  const db = { sessions: { [phone]: { owner: '123' }, '254711111111': { pending: true } }, restrictedPhones: [] }
  const code = source.slice(source.indexOf(';(async () => {', source.indexOf('// ---------- Startup')) + 1, source.indexOf('  if (me) console.log', source.indexOf('// ---------- Startup'))) + '\n})()'
  let release
  const blocking = new Promise((resolve) => { release = resolve })
  const task = vm.runInNewContext(code, {
    db, path, SESSIONS_DIR: '/fake/sessions',
    hasCreds: () => true, startSessionStaggered: (number) => { events.push('start:' + number); return {} },
    tg: { call: () => { events.push('telegram'); return blocking } },
    console: { error() {} }
  })
  assert.deepEqual(events, ['start:' + phone, 'telegram'])
  release(null); await task
})
