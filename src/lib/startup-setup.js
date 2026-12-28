'use strict'
const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const { neon, configuredBanner } = require('./neon-console')
const tokenOk = (v) => /^\d+:[\w-]{20,}$/.test(String(v || '').trim())
const idsOk = (v) => /^\d+(\s*,\s*\d+)*$/.test(String(v || '').trim())
const setupFile = (env) => path.join(path.resolve(env.DATA_DIR || path.join(__dirname, '..', '..', 'data')), 'telegram-setup.json')
function loadSetup(env = process.env) {
  let saved = {}
  try { saved = JSON.parse(fs.readFileSync(setupFile(env), 'utf8')) } catch {}
  if (!tokenOk(env.TELEGRAM_BOT_TOKEN) && tokenOk(saved.TELEGRAM_BOT_TOKEN)) env.TELEGRAM_BOT_TOKEN = saved.TELEGRAM_BOT_TOKEN
  const ids = env.TELEGRAM_ADMIN_IDS || env.TELEGRAM_ADMIN_ID
  env.TELEGRAM_ADMIN_IDS = idsOk(ids) ? String(ids).replace(/\s+/g, '') : (idsOk(saved.TELEGRAM_ADMIN_IDS) ? saved.TELEGRAM_ADMIN_IDS : '')
  return env
}
async function askTelegramSetup({ env = process.env, input = process.stdin, output = process.stdout } = {}) {
  loadSetup(env)
  if (tokenOk(env.TELEGRAM_BOT_TOKEN) && idsOk(env.TELEGRAM_ADMIN_IDS)) {
    if (env.WHITEMD_SUPERVISED !== '1') output.write(configuredBanner(env))
    return
  }
  const rl = readline.createInterface({ input, terminal: false })
  const lines = rl[Symbol.asyncIterator]()
  const ask = async (question, valid) => {
    for (;;) {
      // Hosting panels may buffer partial lines: always end each prompt with a newline.
      output.write(neon(`[TELEGRAM] ${question}`, '57;255;136', env) + '\n')
      output.write(neon('Type your answer in the console command box and press Enter.', '0;243;255', env) + '\n')
      const answer = await lines.next()
      if (answer.done) { const error = new Error('Console input closed. Set TELEGRAM_BOT_TOKEN and TELEGRAM_ADMIN_IDS in Pterodactyl Startup, then restart.'); error.code = 78; throw error }
      const value = String(answer.value).trim()
      if (valid(value)) return value
      output.write(neon('[WARN] Invalid value. Please try again.', '255;200;70', env) + '\n')
    }
  }
  output.write(neon('\n╭──────────────────────────────────────╮\n│ WHITE MD · PANEL STARTUP             │\n╰──────────────────────────────────────╯', '0;243;255', env) + '\n')
  output.write(neon('[SYSTEM] Ready for authentication credentials.', '57;255;136', env) + '\n')
  output.write('Credentials are not printed by the bot. Keep your hosting console private.\n')
  try {
    if (!tokenOk(env.TELEGRAM_BOT_TOKEN)) {
      env.TELEGRAM_BOT_TOKEN = await ask('Enter Telegram Bot Token: (get it from @BotFather)', tokenOk)
      output.write(neon('[SUCCESS] Token format accepted. Telegram sign-in follows configuration.', '57;255;136', env) + '\n')
    }
    if (!idsOk(env.TELEGRAM_ADMIN_IDS)) env.TELEGRAM_ADMIN_IDS = (await ask('Enter Telegram Admin ID (comma separated for several): ', idsOk)).replace(/\s+/g, '')
  } finally { rl.close() }
  try {
    const file = setupFile(env)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file + '.tmp', JSON.stringify({ TELEGRAM_BOT_TOKEN: env.TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_IDS: env.TELEGRAM_ADMIN_IDS }), { mode: 0o600 })
    fs.chmodSync(file + '.tmp', 0o600)
    fs.renameSync(file + '.tmp', file)
    output.write('[WHITEMD BETA] Setup saved privately in the data folder; future restarts reuse it.\n')
  } catch { output.write('[WHITEMD BETA] Could not save setup. Set the same values in Pterodactyl Startup to keep them after restart.\n') }
  output.write(configuredBanner(env))
}
module.exports = { tokenOk, idsOk, loadSetup, askTelegramSetup }
