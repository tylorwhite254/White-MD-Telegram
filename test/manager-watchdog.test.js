'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
test('web manager force-stops an unresponsive child and never kills its replacement', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/manager.js'), 'utf8')
  let check, force
  const kills = [], s = { phone: '123', port: 4100, startedAt: 0, proc: { exitCode: null, signalCode: null, kill: (signal) => kills.push(signal) } }
  const sessions = new Map([[s.phone, s]])
  const context = { sessions, shuttingDown: false, Date: { now: () => 200000 }, AbortSignal,
    fetch: async () => { throw new Error('hung') }, console: { warn() {} },
    setInterval: (fn) => { check = fn; return { unref() {} } },
    setTimeout: (fn) => { force = fn; return { unref() {} } } }
  vm.runInNewContext(source.slice(source.indexOf('let checkingChildren = false'), source.indexOf("for (const sig of ['SIGINT', 'SIGTERM'])")), context)
  await check(); await check(); assert.deepEqual(kills, [])
  await check(); assert.deepEqual(kills, ['SIGTERM'])
  sessions.set(s.phone, { ...s }); force(); assert.deepEqual(kills, ['SIGTERM'])
  sessions.set(s.phone, s); force(); assert.deepEqual(kills, ['SIGTERM', 'SIGKILL'])
})
