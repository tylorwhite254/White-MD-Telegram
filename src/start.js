'use strict'
// All default entrypoints use Telegram setup and a crash supervisor.
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 20 || (major === 20 && minor < 19) || major === 21 || (major === 22 && minor < 12)) {
  console.error(`[WHITEMD BETA] Node.js ${process.versions.node} is too old. Choose Node.js 22 in Pterodactyl Startup, then restart.`)
  process.exit(1)
}
require('dotenv').config()
try {
  for (const [key, value] of Object.entries(require('../telegram.config.js'))) {
    const text = String(value ?? '').trim()
    if (text && !/^PUT_YOUR_/.test(text) && !String(process.env[key] || '').trim()) process.env[key] = text
  }
} catch {}
const { askTelegramSetup } = require('./lib/startup-setup')
const { watchChild } = require('./lib/child-recovery')
const { watchHeartbeat } = require('./lib/supervisor-health')
async function start() {
  // Setup is deliberately first: no manager, web server, or child bot loads before
  // the token and then the admin user ID have been supplied or restored.
  await askTelegramSetup()
  const mode = String(process.env.BOT_MODE || 'telegram').trim().toLowerCase()
  if (!process.env.WHITEMD_SUPERVISED && process.env.WHITEMD_NO_SUPERVISOR !== '1') {
    const { spawn } = require('node:child_process')
    let child = null
    let stopping = false
    let quickCrashes = 0
    let cancel = () => {}
    let stopTimer = null
    let cancelHeartbeat = () => {}
    const run = () => {
      if (stopping) return
      const started = Date.now()
      child = spawn(process.execPath, [__filename], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, WHITEMD_SUPERVISED: '1' } })
      cancelHeartbeat = watchHeartbeat(child, { active: () => !stopping })
      cancel = watchChild(child, {
        active: () => !stopping,
        restart: run,
        onFailure: () => { quickCrashes = Date.now() - started < 10000 ? quickCrashes + 1 : 0 },
        delay: () => { const wait = Math.min(30000, 500 * 2 ** Math.min(Math.max(0, quickCrashes - 1), 6)); console.warn(`[WHITEMD BETA] Bot stopped; restarting in ${wait / 1000}s`); return wait }
      })
      child.on('exit', (code) => { if (stopping) { clearTimeout(stopTimer); process.exit(code ?? 0) } })
    }
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
      stopping = true; cancel(); cancelHeartbeat()
      try { child?.kill(signal) } catch {}
      stopTimer = setTimeout(() => { try { child?.kill('SIGKILL') } catch {} process.exit(0) }, 15000)
      stopTimer.unref()
    })
    run()
    return
  }
  if (typeof process.send === 'function') {
    const heartbeat = () => {
      if (!process.connected) return
      try { process.send({ type: 'white-md-heartbeat' }, () => {}) } catch {}
    }
    heartbeat()
    setInterval(heartbeat, 10000).unref()
  }
  if (mode === 'telegram' || mode === 'tg') require('./telegram-manager.js')
  else if (mode === 'multi' || mode === 'web') require('./manager.js')
  else require('./index.js')
}
start().catch((error) => { console.error('[WHITEMD BETA]', error.message); process.exit(error.code === 78 ? 78 : 1) })
