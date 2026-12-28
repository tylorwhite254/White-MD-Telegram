'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { watchChild } = require('../src/lib/child-recovery')
const { installFatalRecovery } = require('../src/lib/fatal-recovery')
test('unexpected fatal errors exit once so the supervisor replaces the broken process', () => {
  const processRef = new EventEmitter(), exits = []
  processRef.exit = (code) => exits.push(code)
  installFatalRecovery({ name: 'test', processRef, log() {} })
  processRef.emit('uncaughtException', new Error('broken'))
  processRef.emit('unhandledRejection', new Error('another'))
  assert.deepEqual(exits, [1])
})
test('cancelled recovery never resurrects an intentionally stopped bot', () => {
  const child = new EventEmitter(), timers = [], cleared = []
  let restarts = 0
  const cancel = watchChild(child, { active: () => true, restart: () => restarts++, delay: () => 1, setTimer: (f) => { timers.push(f); return 10 }, clearTimer: (id) => cleared.push(id) })
  child.emit('error', new Error('crash')); child.emit('exit', 1)
  assert.equal(timers.length, 1)
  cancel(); timers[0]()
  assert.equal(restarts, 0)
  assert.deepEqual(cleared, [10])
})
test('a real child crash restarts with persisted iPhone/private settings and answers again', { timeout: 10000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'white-crash-test-'))
  const file = path.join(dir, 'settings.json')
  let child, cancel, active = true, runs = 0
  const code = `const fs=require('node:fs'); const file=process.argv[1]; if (!fs.existsSync(file)) { fs.writeFileSync(file, JSON.stringify({menuStyle:'iphone',botMode:'private'})); process.exit(1) } const settings=JSON.parse(fs.readFileSync(file)); process.on('message', m=>{if(m==='ping') process.send({reply:'Pong',settings})}); process.send('ready')`
  try {
    const reply = await new Promise((resolve, reject) => {
      const run = () => {
        runs++
        child = spawn(process.execPath, ['-e', code, file], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
        cancel = watchChild(child, { active: () => active, restart: run, delay: () => 20 })
        child.on('message', (m) => { if (m === 'ready') child.send('ping'); else resolve(m) })
        child.on('error', reject)
      }
      run()
    })
    assert.equal(runs, 2)
    assert.deepEqual(reply, { reply: 'Pong', settings: { menuStyle: 'iphone', botMode: 'private' } })
  } finally { active = false; cancel?.(); child?.kill(); fs.rmSync(dir, { recursive: true, force: true }) }
})
