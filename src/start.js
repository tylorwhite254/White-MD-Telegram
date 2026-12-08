// Picks how WhiteMD Beta runs. BOT_MODE=multi runs the web-pairing manager (Render);
// anything else runs a single bot that pairs from the panel console.
// The WhatsApp library can only be loaded by Node.js 22.12+ (or 20.19+). Say so clearly instead of crashing.
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 20 || (major === 20 && minor < 19) || (major === 21) || (major === 22 && minor < 12)) {
  console.error(`[WHITEMD BETA] Node.js ${process.versions.node} is too old for this bot. On Pterodactyl choose the "Node.js 22" image in the Startup tab, then restart.`)
  process.exit(1)
}
// Fill empty settings from telegram.config.js (placeholders are ignored).
try {
  require('dotenv').config()
  const cfg = require('../telegram.config.js')
  for (const [k, v] of Object.entries(cfg)) {
    const val = String(v ?? '').trim()
    if (!val || /^PUT_YOUR_/.test(val)) continue
    if (!String(process.env[k] || '').trim()) process.env[k] = val
  }
} catch {}
const fs = require('node:fs')
const path = require('node:path')
const CONFIG_FILE = path.join(__dirname, '..', 'telegram.config.js')

// Asks in the panel console for anything Telegram mode still needs, then saves it to telegram.config.js.
async function askTelegramSetup() {
  const tokenOk = (v) => /^\d+:[\w-]{20,}$/.test(String(v || '').trim())
  const idsOk = (v) => /^\d{4,}(\s*,\s*\d{4,})*$/.test(String(v || '').trim())
  if (tokenOk(process.env.TELEGRAM_BOT_TOKEN) && idsOk(process.env.TELEGRAM_ADMIN_IDS)) return
  const readline = require('node:readline')
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false })
  const lines = rl[Symbol.asyncIterator]()
  const ask = async (q) => { process.stdout.write(q); const r = await lines.next(); return r.done ? null : String(r.value).trim() }
  console.log('\n\x1b[96m[WHITEMD BETA] Telegram setup\x1b[0m — type the answers in this console and press Enter.')
  while (!tokenOk(process.env.TELEGRAM_BOT_TOKEN)) {
    const v = await ask('\x1b[93m> Paste your bot token from @BotFather:\x1b[0m ')
    if (v === null) { console.error('[WHITEMD BETA] No console input. Set TELEGRAM_BOT_TOKEN in telegram.config.js or the Startup tab.'); process.exit(78) }
    if (tokenOk(v)) process.env.TELEGRAM_BOT_TOKEN = v
    else console.log('That does not look like a bot token (example 123456789:AAH...). Try again.')
  }
  while (!idsOk(process.env.TELEGRAM_ADMIN_IDS)) {
    const v = await ask('\x1b[93m> Your Telegram user ID (from @userinfobot; several: 111,222):\x1b[0m ')
    if (v === null) { console.error('[WHITEMD BETA] No console input. Set TELEGRAM_ADMIN_IDS in telegram.config.js or the Startup tab.'); process.exit(78) }
    if (idsOk(v)) process.env.TELEGRAM_ADMIN_IDS = v.replace(/\s+/g, '')
    else console.log('User IDs are numbers only. Try again.')
  }
  rl.close()
  try {
    let text = fs.readFileSync(CONFIG_FILE, 'utf8')
    const put = (key, val) => { text = text.replace(new RegExp(`(${key}:\\s*)'[^']*'`), `$1'${val}'`) }
    put('TELEGRAM_BOT_TOKEN', process.env.TELEGRAM_BOT_TOKEN)
    put('TELEGRAM_ADMIN_IDS', process.env.TELEGRAM_ADMIN_IDS)
    put('BOT_MODE', 'telegram')
    fs.writeFileSync(CONFIG_FILE, text)
    console.log('\x1b[92m[WHITEMD BETA] Saved to telegram.config.js — you will not be asked again.\x1b[0m')
  } catch (error) { console.warn('[WHITEMD BETA] Could not save telegram.config.js:', error.message) }
  console.log('Remember: open your bot in Telegram and press /start.\n')
}

// Supervisor: runs the bot as a child process and starts it again within a second if it ever
// exits unexpectedly, so the host never sees the bot go down.
if (!process.env.WHITEMD_SUPERVISED && process.env.WHITEMD_NO_SUPERVISOR !== '1') {
  const { spawn } = require('node:child_process')
  let child = null
  let stopping = false
  let quickCrashes = 0
  const run = () => {
    const started = Date.now()
    child = spawn(process.execPath, [__filename], { stdio: 'inherit', env: { ...process.env, WHITEMD_SUPERVISED: '1' } })
    child.on('exit', (code, signal) => {
      if (stopping) return process.exit(code ?? 0)
      // 78 = setup is missing (no token / admin id); restarting would not help.
      if (code === 78) return process.exit(1)
      quickCrashes = Date.now() - started < 10000 ? quickCrashes + 1 : 0
      const wait = quickCrashes > 10 ? 5000 : 500
      console.warn(`[WHITEMD BETA] bot stopped (${signal || code}); back online in ${wait / 1000}s`)
      setTimeout(run, wait)
    })
  }
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stopping = true; try { child?.kill(sig) } catch {} ; setTimeout(() => process.exit(0), 15000).unref() })
  run()
  return
}

;(async () => {
  const mode = String(process.env.BOT_MODE || 'panel').trim().toLowerCase()
  if (mode === 'telegram' || mode === 'tg') { await askTelegramSetup(); require('./telegram-manager.js') }
  else if (mode === 'multi' || mode === 'web') require('./manager.js')
  else require('./index.js')
})()
