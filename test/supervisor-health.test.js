'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { spawn } = require('node:child_process')
const { watchHeartbeat } = require('../src/lib/supervisor-health')
function setup() {
  let time = 0, check, forced, active = true
  const child = new EventEmitter(), kills = [], cleared = []
  child.exitCode = null; child.signalCode = null; child.kill = (signal) => kills.push(signal)
  const cancel = watchHeartbeat(child, { now: () => time, active: () => active, log() {},
    setEvery: (fn) => { check = fn; return 1 }, clearEvery: (id) => cleared.push(id),
    setTimer: (fn) => { forced = fn; return 2 }, clearTimer: (id) => cleared.push(id) })
  return { child, kills, cleared, cancel, tick: (t) => { time = t; check() }, beat: () => child.emit('message', { type: 'white-md-heartbeat' }), force: () => forced(), deactivate: () => { active = false } }
}
test('heartbeat watchdog gives startup time, then replaces a frozen bot even if SIGTERM is ignored', () => {
  const s = setup()
  s.tick(179999); assert.deepEqual(s.kills, [])
  s.tick(180000); assert.deepEqual(s.kills, ['SIGTERM'])
  s.tick(190000); assert.deepEqual(s.kills, ['SIGTERM'])
  s.force(); assert.deepEqual(s.kills, ['SIGTERM', 'SIGKILL'])
  s.cancel()
})
test('healthy heartbeats keep the bot running during a network outage', () => {
  const s = setup()
  s.tick(170000); s.beat(); s.tick(180000); s.tick(250000)
  assert.deepEqual(s.kills, [])
  s.cancel()
})
test('intentional shutdown and child exit cancel forced recovery', () => {
  const s = setup(); s.tick(180000); s.cancel(); s.force()
  assert.deepEqual(s.kills, ['SIGTERM'])
  assert.deepEqual(s.cleared, [1, 2])
  assert.equal(s.child.listenerCount('message'), 0)
  const other = setup(); other.deactivate(); other.tick(180000)
  assert.deepEqual(other.kills, []); other.child.emit('exit', 0)
  assert.equal(other.child.listenerCount('message'), 0)
})
test('real event-loop freeze is terminated by a separate supervisor', { timeout: 10000 }, async () => {
  const child = spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{}); process.send({type:'white-md-heartbeat'}); while(true){}"], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
  const cancel = watchHeartbeat(child, { timeoutMs: 50, graceMs: 100, killAfterMs: 100, setEvery: (fn) => setInterval(fn, 25), log() {} })
  try {
    const signal = await new Promise((resolve, reject) => { child.once('exit', (_code, signal) => resolve(signal)); child.once('error', reject) })
    assert.equal(signal, 'SIGKILL')
  } finally { cancel(); if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') }
})
