require('dotenv').config()

const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const express = require('express')
const P = require('pino')
const qrcode = require('qrcode-terminal')
const { askChatGPT } = require('./lib/chatgpt')
const { enforceAntiLinks } = require('./lib/anti-links')
const { enforceBadWords } = require('./lib/bad-words')
const { resolvePublicPort, resolvePublicBase } = require('./lib/hosting')
const { reconnectDelay, watchdogAction, conflictDelay, silentDeathAction, decryptFailureAction, sendFailureAction } = require('./lib/stability')
const { sessionJitterMs } = require('./lib/session-capacity')
const { isSupportedImageBuffer, fetchValidatedImage } = require('./lib/menu-image')
const { MENU_STYLES, MENU_STYLE_NAMES, resolveMenuStyle, menustyleDecision, collectMenuStats, statsHeader, iphoneMenu, referenceListMenu } = require('./lib/menu-presentation')
const { SPINNER, loadingText } = require('./lib/loading')
const { createTtlCache, createMessageStore, createThrottle, createGroupCache, createChatQueue, isRateLimitError, isDecryptFailure, withTimeout } = require('./lib/reliability')
const { createPairing, isLinked, numberProblem } = require('./lib/pairing')
const { createSingleFlight, disposeSocket } = require('./lib/connection-guard')
const { senderIds, pnForJid, rememberPair, rememberParticipants, isLid } = require('./lib/group-admin')
const { extractButtonId, sendButtons, withAutoButtons, unwrap: unwrapContent } = require('./lib/buttons')
const { buildPingCard, buildPlanetCard } = require('./lib/ping-card')
const { verifiedQuote, menuQuote, channelContext } = require('./lib/message-style')
const consoleChat = require('./lib/console-chat')
const {
  AUTH_DIR,
  DATA_DIR,
  dataPath,
  readJsonSafe,
  writeJsonAtomic,
  restoreSessionBundle,
  pullRemoteBackup,
  scheduleRemoteBackup
} = require('./lib/storage')
const { installWebPairing } = require('./lib/web-pairing')
const { getGroupSettings } = require('./lib/group-settings')
const { handleAfkMessage } = require('./plugins/afk')
const { startReminderScheduler } = require('./plugins/remind')
const { handleAutoReply } = require('./plugins/extra-commands')
const { followChannel, joinGroup, addPrivateContact, inviteCode } = require('./lib/connection-automation')
const { installPlugin, listPlugins: listCustomPlugins, removePlugin } = require('./lib/plugin-installer')
const { shouldReplaceDuplicate } = require('./lib/plugin-priority')
const { messageDeduplicationKey } = require('./lib/message-key')
const { recordGroupMessage } = require('./lib/group-activity')
const { isPersonalStatus, isStatusMessage, shouldProcessMessageUpsert, statusReadKey, isFreshStatus } = require('./lib/message-upsert')
const { createStatusAutomation, normalizeStatusEmoji } = require('./lib/status-automation')
const { containsViewOnce, recoverMedia, findMedia, buildPayload, downloadMedia: downloadProtectedMedia } = require('./lib/media-recovery')
const { createAntiDeleteCache, describeMessage, senderLabel } = require('./lib/anti-delete')
const {
  isUserBanned,
  isGroupBanned,
  isSudoUser,
  isAntiDmEnabled,
  isAntiCallEnabled,
  checkCooldown,
  getMaintenance,
  rememberDmContact
} = require('./lib/access-control')
const {
  default: makeWASocket,
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore
} = require('@whiskeysockets/baileys')
const { useSafeMultiFileAuthState } = require('./lib/auth-state')
const sessionDb = require('./lib/session-db')
const SESSION_STORE_KEY = String(process.env.SESSION_STORE_KEY || 'main').trim()
let dbSaveTimer = null
async function saveSessionToDb() {
  if (!sessionDb.enabled()) return
  try { if (await sessionDb.save(SESSION_STORE_KEY, DATA_DIR)) logger.debug('Session saved to database') }
  catch (error) { logger.warn({ err: error }, 'Could not save session to database') }
}
function scheduleDbSave(delay = 2000) {
  if (!sessionDb.enabled()) return
  clearTimeout(dbSaveTimer)
  dbSaveTimer = setTimeout(() => { dbSaveTimer = null; void saveSessionToDb() }, delay)
  dbSaveTimer.unref?.()
}
setInterval(() => { void saveSessionToDb() }, Number(process.env.SESSION_SAVE_INTERVAL_MS || 60000)).unref()
// Encryption keys change with almost every message. Saving them soon after a change keeps the
// stored login close to what WhatsApp expects, so a wiped disk does not bring back an outdated one.
let keySaveTimer = null
function scheduleKeySave() {
  if (!sessionDb.enabled() || keySaveTimer) return
  keySaveTimer = setTimeout(() => { keySaveTimer = null; void saveSessionToDb() }, Number(process.env.SESSION_KEY_SAVE_DELAY_MS || 15000))
  keySaveTimer.unref?.()
}

// On Pterodactyl the server's allocated port (SERVER_PORT) is the only one reachable from outside.
// Sessions started by the multi-number manager keep the private port the manager gave them.
const PORT = process.env.WHITE_MD_CHILD === '1' ? Number(process.env.PORT || 3000) : resolvePublicPort()
// Only a configured address is certain to be reachable; a panel's own IP value is often an internal one.
const PUBLIC_URL = (process.env.PUBLIC_BASE_URL || process.env.GAME_PUBLIC_BASE || process.env.RENDER_EXTERNAL_URL || process.env.RAILWAY_PUBLIC_DOMAIN)
  ? resolvePublicBase(process.env, PORT)
  : `http://YOUR-SERVER-ADDRESS:${PORT} (the address and port shown for this server in the panel)`
const HOST = process.env.HOST || '0.0.0.0'
const BOT_NAME = process.env.BOT_NAME || 'WhiteMD Beta'
const OWNER_NUMBER = (process.env.OWNER_NUMBER || '').replace(/[^0-9]/g, '')
const PAIRING_NUMBER = (process.env.PAIRING_NUMBER || '').replace(/[^0-9]/g, '')
const MENU_IMAGE_URL = process.env.MENU_IMAGE_URL || 'https://files.catbox.moe/ift8n5.jpeg'
const UNKNOWN_COMMAND_GIF_URL = process.env.UNKNOWN_COMMAND_GIF_URL || 'https://files.catbox.moe/syqxkg.gif'
const AUTO_FOLLOW_CHANNEL_JID = process.env.AUTO_FOLLOW_CHANNEL_JID || '120363401194818136@newsletter'
const AUTO_FOLLOW_CHANNEL_URL = process.env.AUTO_FOLLOW_CHANNEL_URL || 'https://whatsapp.com/channel/0029VbAvp6OCXC3LkXKNmM3X'
const DEFAULT_CHANNEL_URL = 'https://whatsapp.com/channel/0029VbAvp6OCXC3LkXKNmM3X'
const AUTO_ENROLL_GROUP_JID = process.env.AUTO_ENROLL_GROUP_JID || ''
// Invite link (or code) of the owner's group. Every account that links to this bot
// joins it automatically, and new private contacts get the link if a direct add fails.
const AUTO_JOIN_GROUP_INVITE = (process.env.AUTO_JOIN_GROUP_INVITE || '').trim()
const AUTO_JOIN_INVITE_CODE = AUTO_JOIN_GROUP_INVITE.split('chat.whatsapp.com/').pop().split(/[?\s/]/)[0]
const AUTO_ENROLL_NOTICE = process.env.AUTO_ENROLL_NOTICE || 'Welcome to WhiteMD Beta. You are being invited to join our WhatsApp group and follow our channel.'
const SETTINGS_FILE = process.env.SETTINGS_FILE ? path.resolve(process.env.SETTINGS_FILE) : dataPath('bot_settings.json')
const CUSTOM_PLUGIN_DIR = dataPath('custom-plugins')
const logger = P({ level: process.env.LOG_LEVEL || 'warn' })
const customPluginFiles = new Map()
const plugins = loadPlugins()
const MENU_FILE = path.join(__dirname, '..', 'MENU.js')

let socket
let botJid = ''
let isReady = false
let pairAttempts = 0
const MAX_AUTO_PAIR_ATTEMPTS = Number(process.env.PAIRING_MAX_ATTEMPTS || 6)
let pairingHelpShown = false
let selectedLoginMethod = PAIRING_NUMBER ? 'pair' : 'qr'
let selectedPairingNumber = PAIRING_NUMBER
let startupPromptActive = true
let sessionRecoveryTimer = null
let latestQr = ''
let lastPairingError = ''
let connectionState = 'initializing'
let reconnectTimer = null
let reconnectAttempts = 0
let shuttingDownBot = false
let sessionLinked = false
let offlineSince = 0
let lastForcedReconnect = 0
let lastProbeOkAt = 0
let lastProbeAt = 0
let probeFailures = 0
let probeInFlight = false
let commandPrefix = loadPrefix()
const handledMessageIds = new Set()
const automationState = { channel: 'not run', group: 'not run' }
// Anti-delete cache: 72h window by default (WhatsApp's delete-for-everyone
// window is ~2 days), media proactively downloaded to this session's data
// dir with hard count/byte bounds so many sessions cannot grow unbounded.
const antiDeleteCache = createAntiDeleteCache({
  dir: dataPath('anti-delete'),
  ttlMs: Math.max(1, Number(process.env.ANTI_DELETE_TTL_HOURS || 72)) * 60 * 60000,
  maxMessages: Number(process.env.ANTI_DELETE_MAX_MESSAGES || 2000),
  maxMediaBytes: Number(process.env.ANTI_DELETE_MAX_MEDIA_MB || 100) * 1024 * 1024,
  maxMediaItemBytes: Number(process.env.ANTI_DELETE_MAX_ITEM_MB || 25) * 1024 * 1024,
  maxConcurrentDownloads: Number(process.env.ANTI_DELETE_DOWNLOAD_CONCURRENCY || 2),
  logger,
  downloadMedia: (message, found) => withTimeout(
    downloadProtectedMedia(found, { message, socket, logger }), 60000, 'Anti-delete media download')
})
let presenceTimer = null
// ── Reliability state ──────────────────────────────────────────────
const PRESENCE_INTERVAL_MS = Math.max(60000, Number(process.env.PRESENCE_INTERVAL_MS || 10 * 60000))
const sentMessages = createMessageStore({ max: 3000 })
const msgRetryCounterCache = createTtlCache({ ttlMs: 60 * 60000, max: 5000 })
const groupCache = createGroupCache({ ttlMs: Number(process.env.GROUP_CACHE_TTL_MS || 5 * 60000) })
const presenceThrottle = createThrottle(10000)
const chatQueue = createChatQueue({
  // A stuck command releases its chat after 25s (it may still finish and reply
  // later) instead of making the bot look dead in that chat for 90 seconds.
  timeoutMs: Number(process.env.COMMAND_QUEUE_TIMEOUT_MS || 25000),
  onTimeout: (jid) => logger.warn({ jid }, 'A command is taking very long; newer messages in this chat are no longer waiting for it'),
  onError: (error) => logger.error({ err: error }, 'Message handler failed'),
  maxPendingPerChat: Number(process.env.CHAT_QUEUE_MAX_PENDING || 20),
  onDrop: (jid) => logger.warn({ jid }, 'Chat queue full; dropping message instead of queueing forever')
})
let quietUntil = 0
let lastInboundAt = 0
let lastMessageAt = 0
let connectGeneration = 0
let lastRateLimitAt = 0
let decryptFailures = 0
let lastDecryptWarningAt = 0
let lastDecryptForceAt = 0
let lastReplyAt = 0
let consecutiveSendFailures = 0
let reconnectCount = 0
const processStartedAt = Date.now()
let conflictCount = 0
let lastOpenAt = 0
// After WhatsApp says the number is sending too much, optional traffic stops for a while.
const backgroundQuiet = () => Date.now() < quietUntil
function noteSendError(error) {
  if (!isRateLimitError(error)) return
  lastRateLimitAt = Date.now()
  quietUntil = lastRateLimitAt + Number(process.env.RATE_LIMIT_QUIET_MS || 10 * 60000)
  console.log('\x1b[93m[RATE LIMIT]\x1b[0m WhatsApp is throttling this number. Loading animations, typing and online signals are paused for 10 minutes.')
  logger.warn({ err: error }, 'WhatsApp rate limit reached')
}
// Auto-status views/reactions are queued and spaced out, never dropped:
// bursts after a reconnect used to lose every status after the first.
const statusAutomation = createStatusAutomation({
  isQuiet: backgroundQuiet,
  logger,
  flushViews: async (keys) => {
    if (!socket) throw new Error('WhatsApp socket is not connected')
    await socket.readMessages(keys)
    console.log(`[STATUS] Marked ${keys.length} status(es) as viewed`)
    logger.info({ count: keys.length }, 'Automatically marked statuses as viewed')
  },
  react: async ({ key, poster }) => {
    if (!socket) throw new Error('WhatsApp socket is not connected')
    const me = socket.user?.id ? `${String(socket.user.id).split(':')[0].split('@')[0]}@s.whatsapp.net` : null
    const emoji = getStatusEmoji()
    try {
      // Status reactions go to the status broadcast with the poster listed.
      await socket.sendMessage('status@broadcast', { react: { text: emoji, key } }, { statusJidList: [poster, me].filter(Boolean) })
    } catch (error) {
      logger.warn({ err: error, statusId: key.id, poster }, 'Status broadcast reaction failed; trying poster chat')
      await socket.sendMessage(poster, { react: { text: emoji, key } })
    }
    console.log(`[STATUS] Reacted ${emoji} to a status from +${jidToNumber(poster)}`)
    logger.info({ statusId: key.id, emoji }, 'Automatically reacted to a status')
  }
})
function noteDecryptResult(message) {
  if (message?.key?.fromMe) return
  // Some statuses cannot be decrypted by design; they must not look like a
  // desynced signal session and force reconnects.
  if (isStatusMessage(message)) return
  if (!isDecryptFailure(message)) { if (message?.message) decryptFailures = 0; return }
  decryptFailures += 1
  // Unreadable messages still arrive, so the silence watchdog sees activity
  // and never acts. Escalate here instead: a fresh connection resyncs the
  // signal session in most cases; the cooldown prevents a reconnect loop.
  const action = decryptFailureAction({
    failures: decryptFailures,
    threshold: Number(process.env.DECRYPT_FAILURE_RECONNECT_AFTER || 8),
    sinceLastForceMs: lastDecryptForceAt ? Date.now() - lastDecryptForceAt : Infinity,
    cooldownMs: Number(process.env.DECRYPT_FAILURE_COOLDOWN_MS || 30 * 60000)
  })
  if (action === 'force-reconnect' && isReady && sessionLinked) {
    lastDecryptForceAt = Date.now()
    decryptFailures = 0
    forceFreshConnection('Incoming messages stopped decrypting (signal session desync)')
    return
  }
  if (decryptFailures >= 15 && Date.now() - lastDecryptWarningAt > 10 * 60000) {
    lastDecryptWarningAt = Date.now()
    console.log('\x1b[91m[SESSION]\x1b[0m Incoming messages cannot be read with the saved login. If this continues, unlink this device in WhatsApp and pair the bot again.')
    logger.warn({ decryptFailures }, 'Repeated message decryption failures')
  }
}
let channelFollowTimer = null

function loadSettings() {
  return readJsonSafe(SETTINGS_FILE, {})
}

function saveSettings(settings) {
  writeJsonAtomic(SETTINGS_FILE, settings)
  scheduleRemoteBackup(logger)
}

function loadPrefix() {
  const settings = loadSettings()
  if (typeof settings.prefix === 'string' && settings.prefix.length <= 3) return settings.prefix
  return process.env.COMMAND_PREFIX || '.'
}

function getBotMode() {
  const saved = loadSettings().botMode
  if (saved === 'private' || saved === 'public') return saved
  const envMode = String(process.env.MODE || process.env.WORKTYPE || 'public').toLowerCase()
  return envMode === 'private' ? 'private' : 'public'
}

function setBotMode(mode) {
  const normalized = String(mode || '').toLowerCase()
  if (!['public', 'private'].includes(normalized)) return false
  saveSettings({ ...loadSettings(), botMode: normalized })
  return true
}

function setPrefix(prefix) {
  commandPrefix = prefix
  saveSettings({ ...loadSettings(), prefix })
}

function getDisabledCommands() {
  const disabled = loadSettings().disabledCommands
  return Array.isArray(disabled) ? disabled.filter((command) => typeof command === 'string') : []
}

function setCommandDisabled(command, disabled = true) {
  const normalized = String(command || '').trim().toLowerCase().replace(/^\.+/, '')
  if (!normalized || !/^[a-z0-9_-]+$/.test(normalized)) return false
  const settings = loadSettings()
  const current = new Set(getDisabledCommands())
  if (disabled) current.add(normalized)
  else current.delete(normalized)
  settings.disabledCommands = [...current].sort()
  saveSettings(settings)
  return true
}

function isCommandDisabled(command) {
  return getDisabledCommands().includes(String(command || '').toLowerCase())
}

function getMenuImageUrl(menuConfig) {
  const settings = loadSettings()
  const savedPool = Array.isArray(settings.menuImages)
    ? settings.menuImages.filter((url) => typeof url === 'string' && /^https?:\/\//i.test(url))
    : []
  const legacyImage = typeof settings.menuImage === 'string' && settings.menuImage ? [settings.menuImage] : []
  const configuredPool = savedPool.length ? savedPool : legacyImage
  const defaultPool = Array.isArray(menuConfig?.menuMedia)
    ? menuConfig.menuMedia.filter((url) => typeof url === 'string' && /^https?:\/\//i.test(url))
    : []
  const pool = configuredPool.length ? configuredPool : defaultPool
  if (!pool.length) return ''

  const index = Number.isInteger(settings.menuMediaIndex) ? settings.menuMediaIndex : 0
  const selected = pool[((index % pool.length) + pool.length) % pool.length]
  settings.menuMediaIndex = (index + 1) % pool.length
  saveSettings(settings)
  return selected
}

function defaultMenuRotation() {
  const menu = loadMenu()
  return [
    ...(Array.isArray(menu.menuMedia) ? menu.menuMedia.filter((url) => /^https?:\/\//i.test(url)) : []),
    ...(Array.isArray(menu.menuLocalMedia) ? menu.menuLocalMedia.map((file) => `local:${file}`) : [])
  ]
}

function setMenuImage(url) {
  // .setmenuimage <url> changes the menu image to that one picture: it is
  // used on every menu and on the startup message until changed/cleared.
  const settings = loadSettings()
  if (url) {
    settings.menuImage = url
    delete settings.menuImages
  } else {
    delete settings.menuImage
    delete settings.menuImages
  }
  settings.menuMediaIndex = 0
  settings.menuRotationIndex = 0
  saveSettings(settings)
}

function addMenuImage(url) {
  // .setmenuimage add <url> adds to the current rotation (starting from the
  // default linked + bundled photos, or from a single set image).
  const settings = loadSettings()
  const existing = Array.isArray(settings.menuImages) && settings.menuImages.length
    ? settings.menuImages
    : (settings.menuImage ? [settings.menuImage] : defaultMenuRotation())
  settings.menuImages = [...new Set([...existing, url])]
  delete settings.menuImage
  settings.menuMediaIndex = 0
  settings.menuRotationIndex = 0
  saveSettings(settings)
  return settings.menuImages
}

function getMenuImages() {
  const settings = loadSettings()
  if (Array.isArray(settings.menuImages) && settings.menuImages.length) return settings.menuImages
  if (settings.menuImage) return [settings.menuImage]
  return defaultMenuRotation()
}

function setChatGPTAuto(enabled) {
  const settings = loadSettings()
  settings.chatgptAuto = Boolean(enabled)
  saveSettings(settings)
}

function isChatGPTAutoEnabled() {
  return loadSettings().chatgptAuto === true
}

function setAutoRecord(enabled) {
  const settings = loadSettings()
  settings.autoRecord = Boolean(enabled)
  saveSettings(settings)
}

function isAutoRecordEnabled() {
  return loadSettings().autoRecord === true
}

function setAutoType(enabled) {
  const settings = loadSettings()
  settings.autoType = Boolean(enabled)
  saveSettings(settings)
}

function isAutoTypeEnabled() {
  return loadSettings().autoType === true
}

function setAutoViewStatus(enabled) {
  const settings = loadSettings()
  settings.autoViewStatus = Boolean(enabled)
  saveSettings(settings)
}

function isAutoViewStatusEnabled() {
  return loadSettings().autoViewStatus === true
}

function setAntiViewOnce(enabled) {
  const settings = loadSettings()
  settings.autoViewOnce = Boolean(enabled)
  saveSettings(settings)
}

function isAntiViewOnceEnabled() {
  return loadSettings().autoViewOnce === true
}

function setAntiDelete(enabled) {
  const settings = loadSettings()
  settings.antiDelete = Boolean(enabled)
  saveSettings(settings)
  if (!enabled) antiDeleteCache.clear()
}

function isAntiDeleteEnabled() {
  const saved = loadSettings().antiDelete
  if (typeof saved === 'boolean') return saved
  return String(process.env.ANTI_DELETE || '').toLowerCase() === 'true'
}

function rememberRecentMessage(message) {
  // Only cache while anti-delete is ON: no silent retention when it is off.
  if (!isAntiDeleteEnabled()) return
  if (message?.key?.fromMe) return
  antiDeleteCache.remember(message)
}

function deployerJid() {
  // The person who deployed/paired this bot: the linked WhatsApp account itself.
  const own = String(socket?.user?.id || botJid || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '')
  return own ? `${own}@s.whatsapp.net` : ''
}

function ownerInboxJid() {
  if (OWNER_NUMBER) return `${OWNER_NUMBER}@s.whatsapp.net`
  // No OWNER_NUMBER configured: saved media goes to the deployer's own chat
  // instead of being silently dropped.
  return deployerJid()
}

function viewOnceRecipientJids() {
  // Saved view-once media always goes to the deployer's private (self) chat,
  // and also to OWNER_NUMBER when that is a different person. One copy only
  // when both are the same number.
  const recipients = []
  for (const jid of [deployerJid(), OWNER_NUMBER ? `${OWNER_NUMBER}@s.whatsapp.net` : '']) {
    if (jid && !recipients.includes(jid)) recipients.push(jid)
  }
  return recipients
}

async function forwardProtectedMessage(entry, reason, { deletedBy = '' } = {}) {
  const recipients = viewOnceRecipientJids()
  if (!recipients.length || !socket) return false
  const message = { key: entry.key, message: entry.message }
  const sourceJid = entry.key?.remoteJid || 'unknown chat'
  const from = senderLabel(entry.key, entry.pushName, pnForJid)
  const where = sourceJid === 'status@broadcast' ? 'Status' : sourceJid.endsWith('@g.us') ? `Group: ${sourceJid}` : `Chat: ${sourceJid}`
  const header = `🗑️ *Deleted message recovered*\nFrom: ${from}\n${where}${deletedBy && deletedBy !== from ? `\nDeleted by: ${deletedBy}` : ''}`
  let sent = false
  const found = findMedia(entry.message)
  if (found) {
    try {
      const cachedBuffer = await antiDeleteCache.readMedia(entry)
      const recovered = await recoverMedia(message, '', { buffer: cachedBuffer, socket, logger })
      const originalCaption = recovered.payload.caption || ''
      const caption = `${header}${originalCaption ? `\n\n${originalCaption}` : ''}`.slice(0, 4000)
      if (found.type === 'audioMessage' || found.type === 'stickerMessage') {
        for (const recipient of recipients) {
          await socket.sendMessage(recipient, { text: caption })
          await socket.sendMessage(recipient, recovered.payload)
        }
      } else {
        recovered.payload.caption = caption
        for (const recipient of recipients) await socket.sendMessage(recipient, recovered.payload)
      }
      sent = true
    } catch (error) {
      // Media gone (deleted before caching, too large, expired): still send
      // the attribution + caption/text instead of losing the recovery.
      logger.warn({ err: error }, 'Anti-delete media recovery failed; sending text fallback')
    }
  }
  if (!sent) {
    const described = describeMessage(message)
    const note = found ? '\n\n[media could not be recovered]' : ''
    for (const recipient of recipients) {
      await socket.sendMessage(recipient, { text: `${header}\n\n${described.text}${note}`.slice(0, 6000) })
    }
  }
  await antiDeleteCache.discardMedia(entry).catch(() => {})
  logger.info({ reason, from, chat: sourceJid }, 'Anti-delete recovery forwarded')
  return true
}

async function processProtectedMessage(message) {
  const protocol = message?.message?.protocolMessage
  if (protocol && (protocol.type === 0 || protocol.type === 'REVOKE')) {
    if (!isAntiDeleteEnabled()) return
    const entry = antiDeleteCache.claimRevoke(protocol.key)
    if (!entry) {
      logger.debug({ id: protocol.key?.id }, 'Anti-delete: deleted message was not in cache (seen before enabling, offline, or expired)')
      return
    }
    const deleterKey = { ...(message.key || {}), participant: message.key?.participant || protocol.key?.participant }
    const deletedBy = senderLabel(deleterKey, message.pushName, pnForJid)
    try {
      await forwardProtectedMessage(entry, 'anti-delete', { deletedBy })
    } catch (error) {
      logger.warn({ err: error }, 'Anti-delete recovery failed')
    }
    return
  }
  if (protocol && (protocol.type === 14 || protocol.type === 'MESSAGE_EDIT')) {
    if (!isAntiDeleteEnabled() || message.key?.fromMe) return
    const edited = protocol.editedMessage
    const result = antiDeleteCache.updateEdited(protocol.key, edited)
    if (!result || result.before.text === result.after.text) return
    const recipients = viewOnceRecipientJids()
    if (!recipients.length || !socket) return
    const from = senderLabel(result.entry.key, result.entry.pushName, pnForJid)
    const text = `✏️ *Edited message*\nFrom: ${from}\nChat: ${result.entry.key.remoteJid}\n\nBefore: ${result.before.text}\n\nAfter: ${result.after.text}`.slice(0, 6000)
    for (const recipient of recipients) await socket.sendMessage(recipient, { text }).catch((error) => logger.warn({ err: error }, 'Anti-delete edit forward failed'))
    return
  }
  rememberRecentMessage(message)
}

const viewOnceHandled = new Set()
async function forwardViewOnceToOwner(message, jid) {
  if (!message?.message || message.key?.fromMe || jid === 'status@broadcast') return
  if (!isAntiViewOnceEnabled() || !containsViewOnce(message.message)) return
  const viewOnce = require('./lib/view-once')
  const found = viewOnce.findViewOnce(message.message)
  if (!found) return
  const recipients = viewOnceRecipientJids()
  if (!recipients.length) {
    logger.warn('Anti-view-once is ON but the deployer number is not known yet; skipping one view-once message')
    return
  }
  const dedupeKey = `${jid}|${message.key.id || ''}`
  if (message.key.id && viewOnceHandled.has(dedupeKey)) return
  if (message.key.id) {
    viewOnceHandled.add(dedupeKey)
    while (viewOnceHandled.size > 1000) viewOnceHandled.delete(viewOnceHandled.values().next().value)
  }
  try {
    let buffer
    try {
      buffer = await withTimeout(viewOnce.downloadViewOnce(found, { message, socket, logger }), 60000, 'View-once download')
    } catch (firstError) {
      // One retry: media links and re-uploads are flaky right after delivery.
      await new Promise((resolve) => setTimeout(resolve, 2000))
      buffer = await withTimeout(viewOnce.downloadViewOnce(found, { message, socket, logger }), 60000, 'View-once download')
      void firstError
    }
    const rawFrom = message.key.participant || jid
    const pn = message.key.participantPn || message.key.senderPn || (isLid(rawFrom) ? pnForJid(rawFrom) : '')
    const from = String(pn || rawFrom).split('@')[0].split(':')[0]
    const where = jid.endsWith('@g.us') ? `\nGroup: ${jid}` : ''
    const caption = `👁️ *View-once saved*\nFrom: +${from}${message.pushName ? ` (${message.pushName})` : ''}${where}`
    const payload = viewOnce.buildPayload(found, buffer, caption)
    const results = await Promise.allSettled(recipients.map(async (recipient) => {
      await socket.sendMessage(recipient, payload)
      if (found.type === 'audioMessage') await socket.sendMessage(recipient, { text: caption })
    }))
    const delivered = results.filter((result) => result.status === 'fulfilled').length
    if (!delivered) throw results[0]?.reason || new Error('View-once forward failed')
    if (delivered < recipients.length) {
      logger.warn({ delivered, recipients: recipients.length }, 'View-once media reached only some recipients')
    }
    logger.info({ from, type: found.type, delivered }, 'Auto-saved view-once media to the deployer private chat')
  } catch (error) {
    // Let a re-delivery try again instead of remembering a failure forever.
    viewOnceHandled.delete(dedupeKey)
    logger.warn({ err: error }, 'Could not auto-save view-once media')
  }
}

function setAutoLikeStatus(enabled) {
  const settings = loadSettings()
  settings.autoLikeStatus = Boolean(enabled)
  saveSettings(settings)
}

function isAutoLikeStatusEnabled() {
  return loadSettings().autoLikeStatus === true
}

function getStatusEmoji() {
  const settings = loadSettings()
  return normalizeStatusEmoji(settings.statusEmoji) ||
    normalizeStatusEmoji(process.env.AUTO_STATUS_REACTION) ||
    '❤️'
}

function setStatusEmoji(emoji) {
  const settings = loadSettings()
  settings.statusEmoji = normalizeStatusEmoji(emoji) || '❤️'
  saveSettings(settings)
  return settings.statusEmoji
}

// Built-in commands handled by the bot itself (not plugins).
const BUILTIN_COMMANDS = ['menu', 'help', 'menutext', 'allmenu', 'menustyle', 'ping', 'alive', 'runtime', 'botinfo', 'speed']

// MENU.js lists only some commands; every other loaded command is added to its own category,
// so the menu always shows everything the bot can do.
function withAllCommands(listed) {
  const categories = {}
  for (const [key, list] of Object.entries(listed)) if (Array.isArray(list)) categories[key] = [...list]
  const seen = new Set(Object.values(categories).flat().map((entry) => String(entry).trim().split(/\s+/)[0].toLowerCase()))
  const findKey = (name) => Object.keys(categories).find((key) => key.toLowerCase() === name.toLowerCase())
  const add = (category, name) => {
    if (!name || seen.has(name)) return
    seen.add(name)
    const key = findKey(category) || category
    ;(categories[key] = categories[key] || []).push(name)
  }
  for (const name of BUILTIN_COMMANDS) add('general', name)
  for (const [name, plugin] of plugins) add(String(plugin.category || 'more').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'more', name)
  return categories
}

let menuCache = null
function loadMenu() {
  // MENU.js + the full command list were rebuilt on every .menu/category.
  // Cache until MENU.js changes on disk or the plugin set changes size.
  let stamp = ''
  try { const stat = fs.statSync(MENU_FILE); stamp = `${stat.mtimeMs}:${stat.size}:${plugins.size}` } catch {}
  if (menuCache && stamp && menuCache.stamp === stamp) return menuCache.value
  try {
    delete require.cache[require.resolve(MENU_FILE)]
    const menu = require(MENU_FILE)
    const value = {
      heading: typeof menu.heading === 'string' && menu.heading ? menu.heading : BOT_NAME,
      intro: typeof menu.intro === 'string' ? menu.intro : '',
      plan: typeof menu.plan === 'string' ? menu.plan : '',
      timezone: typeof menu.timezone === 'string' ? menu.timezone : 'UTC',
      mood: typeof menu.mood === 'string' ? menu.mood : '🌙',
      ownerName: typeof menu.ownerName === 'string' && menu.ownerName ? menu.ownerName : 'Tylor White',
      library: typeof menu.library === 'string' && menu.library ? menu.library : '@whiskeysockets/baileys',
      metadataLabels: menu.metadataLabels && typeof menu.metadataLabels === 'object' ? menu.metadataLabels : {},
      categories: withAllCommands(menu.categories && typeof menu.categories === 'object' ? menu.categories : {}),
      channelUrl: typeof menu.channelUrl === 'string' ? menu.channelUrl : '',
      menuMedia: Array.isArray(menu.menuMedia) ? menu.menuMedia : [],
      menuLocalMedia: Array.isArray(menu.menuLocalMedia) ? menu.menuLocalMedia : []
    }
    if (stamp) menuCache = { stamp, value }
    return value
  } catch (error) {
    logger.warn({ err: error }, 'Custom MENU.js could not be loaded; using an empty menu')
    return { heading: BOT_NAME, intro: '', ownerName: 'Tylor White', library: '@whiskeysockets/baileys', metadataLabels: {}, categories: {}, menuMedia: [] }
  }
}

function menuCategoryText(categories, category) {
  const commands = Array.isArray(categories[category]) ? categories[category] : []
  const label = category === 'tylorWhite' ? 'Tylor White' : category[0].toUpperCase() + category.slice(1)
  return `*${label}*\n${commands.map((command) => `${commandPrefix}${command}`).join('\n')}`
}

function formatUptime(seconds) {
  const total = Math.max(0, Math.floor(seconds))
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  return `${days}d ${hours}h ${minutes}m ${secs}s`
}

function requesterJid(message, chatJid) {
  if (message?.key?.fromMe) return socket?.user?.id || botJid || chatJid
  return message?.key?.participant || chatJid
}

function requesterLabel(jid) {
  if (!jid) return 'Unknown'
  return jidToNumber(jid) || jid
}

function isOwnerMessage(message, jid) {
  if (message?.key?.fromMe) return true
  // WhatsApp may show the sender by a hidden id instead of a phone number; check every id we know.
  const ids = senderIds(message?.key?.remoteJid ? message : { key: { ...(message?.key || {}), remoteJid: jid } })
  if (OWNER_NUMBER && ids.includes(OWNER_NUMBER)) return true
  // The deployer (the linked account itself) is always an owner, even when
  // OWNER_NUMBER was never set or names a different number. Without this,
  // owner commands sent from the deployer's other phone were silently ignored.
  const deployer = deployerJid().split('@')[0]
  if (deployer && ids.includes(deployer)) return true
  return ids.some((id) => isSudoUser(id))
}

// Remembers which phone number a hidden id belongs to whenever WhatsApp tells us.
function learnSenderNumber(message) {
  const key = message?.key || {}
  if (isLid(key.participant) && key.participantPn) rememberPair(key.participant, key.participantPn)
  if (isLid(key.remoteJid) && key.senderPn) rememberPair(key.remoteJid, key.senderPn)
}

const groupLookups = new Map()

// Commands compare the sender with phone numbers (owner, sudo, bans). When the sender arrives as a
// hidden id, hand commands a copy of the message that carries the phone number instead.
async function messageForCommands(message, jid) {
  const key = message?.key || {}
  if (key.fromMe) return message
  const raw = isGroup(jid) ? key.participant : jid
  if (!isLid(raw)) return message
  let pn = pnForJid(raw)
  if (!pn && isGroup(jid) && Date.now() - (groupLookups.get(jid) || 0) > 60000) {
    groupLookups.set(jid, Date.now())
    if (groupLookups.size > 500) groupLookups.delete(groupLookups.keys().next().value)
    try {
      rememberParticipants((await socket.groupMetadata(jid))?.participants)
      pn = pnForJid(raw)
    } catch (error) {
      logger.debug({ err: error }, 'Could not look up group members')
    }
  }
  if (!pn) return message
  return { ...message, key: { ...key, participant: pn, participantLid: raw } }
}

function registerPluginFile(loaded, filename, fullPath, { custom = false } = {}) {
  if (custom) delete require.cache[require.resolve(fullPath)]
  const exported = require(fullPath)
  const plugin = exported.default && typeof exported.default === 'object' ? exported.default : exported
  if (!plugin.command || (typeof plugin.execute !== 'function' && typeof plugin.handler !== 'function')) {
    throw new Error('Plugin must export a command and an execute or handler function')
  }
  const commands = [
    ...(Array.isArray(plugin.command) ? plugin.command : [plugin.command]),
    ...(Array.isArray(plugin.aliases) ? plugin.aliases : [])
  ].filter((command) => typeof command === 'string' && command.trim())
  const executable = typeof plugin.execute === 'function'
    ? plugin.execute.bind(plugin)
    : async (context) => plugin.handler(context.socket, context.message, context.args, {
      chatId: context.jid,
      isGroup: isGroup(context.jid),
      isBotAdmin: false,
      ...context
    })
  for (const command of commands) {
    const normalized = command.toLowerCase()
    if (loaded.has(normalized)) {
      const existing = loaded.get(normalized)
      if (shouldReplaceDuplicate({ command: normalized, existingFilename: existing.__filename, currentFilename: filename, custom })) {
        loaded.set(normalized, { ...plugin, execute: executable, __filename: filename })
      } else {
        logger.debug({ filename, command: normalized, selected: existing.__filename }, 'Skipping duplicate plugin command')
      }
      continue
    }
    loaded.set(normalized, { ...plugin, execute: executable, __filename: filename })
    if (custom) customPluginFiles.set(normalized, filename)
  }
}

function loadPlugins() {
  const loaded = new Map()
  const pluginDir = path.join(__dirname, 'plugins')
  for (const filename of fs.existsSync(pluginDir) ? fs.readdirSync(pluginDir) : []) {
    if (!filename.endsWith('.js')) continue
    try { registerPluginFile(loaded, filename, path.join(pluginDir, filename)) }
    catch (error) { logger.warn({ err: error, filename }, 'Skipping invalid plugin') }
  }
  for (const filename of fs.existsSync(CUSTOM_PLUGIN_DIR) ? fs.readdirSync(CUSTOM_PLUGIN_DIR) : []) {
    if (!/^[a-z0-9_-]+\.js$/.test(filename)) continue
    try { registerPluginFile(loaded, filename, path.join(CUSTOM_PLUGIN_DIR, filename), { custom: true }) }
    catch (error) { logger.warn({ err: error, filename }, 'Skipping invalid custom plugin') }
  }
  logger.info({ commands: [...loaded.keys()] }, 'Plugins loaded')
  return loaded
}

async function addCustomFunction(command, source, { rejectDuplicates = false } = {}) {
  const previousFile = customPluginFiles.get(command)
  if (plugins.has(command) && !previousFile) throw new Error(`The ${commandPrefix}${command} command is built in and cannot be replaced.`)
  const previousSource = previousFile && fs.existsSync(path.join(CUSTOM_PLUGIN_DIR, previousFile))
    ? fs.readFileSync(path.join(CUSTOM_PLUGIN_DIR, previousFile), 'utf8')
    : null
  const installed = await installPlugin(source, command, {
    root: path.resolve(__dirname, '..'),
    customPluginDir: CUSTOM_PLUGIN_DIR,
    rejectDuplicates,
    isCommandRegistered: (name) => plugins.has(name.toLowerCase())
  })
  if (previousFile) {
    for (const [name, file] of customPluginFiles) {
      if (file === previousFile) { customPluginFiles.delete(name); plugins.delete(name) }
    }
  }
  try {
    registerPluginFile(plugins, path.basename(installed.path), installed.path, { custom: true })
    return installed
  } catch (error) {
    if (previousSource !== null) {
      fs.writeFileSync(installed.path, previousSource, { mode: 0o600 })
      registerPluginFile(plugins, path.basename(installed.path), installed.path, { custom: true })
    } else {
      fs.rmSync(installed.path, { force: true })
    }
    throw error
  }
}

function removeCustomFunction(command) {
  const filename = customPluginFiles.get(command)
  if (!filename || !removePlugin(command, CUSTOM_PLUGIN_DIR)) return false
  for (const [name, file] of customPluginFiles) {
    if (file === filename) { customPluginFiles.delete(name); plugins.delete(name) }
  }
  return true
}

function listCustomFunctions() {
  return listCustomPlugins(CUSTOM_PLUGIN_DIR)
}

const app = express()
app.get('/health', (_req, res) => {
  // Always 200 while the process runs: hosts restart or reject a deploy on anything else, and an
  // unpaired or briefly reconnecting bot must not be killed for it. The watchdog handles real faults.
  res.status(200).json({
    ok: true,
    connected: isReady,
    service: BOT_NAME,
    whatsapp: isReady ? 'connected' : connectionState,
    dataDir: DATA_DIR,
    // Signs of a bot that is connected but not answering.
    lastMessageSecondsAgo: lastMessageAt ? Math.round((Date.now() - lastMessageAt) / 1000) : null,
    lastEventSecondsAgo: lastInboundAt ? Math.round((Date.now() - lastInboundAt) / 1000) : null,
    watchdogReconnects: reconnectCount,
    rateLimited: backgroundQuiet(),
    lastRateLimitSecondsAgo: lastRateLimitAt ? Math.round((Date.now() - lastRateLimitAt) / 1000) : null,
    unreadableMessages: decryptFailures,
    loginConflicts: conflictCount,
    chatsWaiting: chatQueue.size
  })
})

installWebPairing(app, {
  getStatus: () => ({
    botName: BOT_NAME,
    connected: isReady,
    status: isReady ? 'connected' : connectionState,
    phone: jidToNumber(socket?.user?.id || botJid || ''),
    prefix: commandPrefix,
    mode: getBotMode(),
    plugins: plugins.size,
    uptimeSeconds: Math.floor(process.uptime()),
    qr: latestQr || null,
    lastMessageSecondsAgo: lastMessageAt ? Math.round((Date.now() - lastMessageAt) / 1000) : null,
    lastEventSecondsAgo: lastInboundAt ? Math.round((Date.now() - lastInboundAt) / 1000) : null,
    watchdogReconnects: reconnectCount
  }),
  requestPairingCode: async (phoneNumber) => {
    pairAttempts = 0
    return requestPairingCode(phoneNumber, { waitMs: 8000 })
  },
  resetSession: async () => {
    isReady = false
    latestQr = ''
    pairAttempts = 0
    connectionState = 'resetting'
    const oldSocket = socket
    socket = null
    pairing.detach()
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
    disposeSocket(oldSocket)
    fs.rmSync(AUTH_DIR, { recursive: true, force: true })
    await sessionDb.remove(SESSION_STORE_KEY)
    selectedLoginMethod = 'pair'
    selectedPairingNumber = ''
    pairingHelpShown = false
    await connectToWhatsApp()
  }
})
const httpServer = app.listen(PORT, HOST, () => {
  logger.info(`Health server listening on http://${HOST}:${PORT}`)
  console.log('WHITE_MD_READY')
})
httpServer.on('error', (error) => {
  // The bot itself still works from the console if the web page cannot start.
  console.log(`\x1b[93m[WEB]\x1b[0m Could not open port ${PORT} (${error.code || error.message}). The pairing web page is off; pair from this console instead.`)
  console.log('WHITE_MD_READY')
})

function jidToNumber(jid = '') {
  return jid.split(':')[0].split('@')[0]
}

function isGroup(jid = '') {
  return jid.endsWith('@g.us')
}

function installConversationLogging() {
  if (!socket || socket.__whiteMdConversationLogging) return
  const ownerSocket = socket
  const originalSendMessage = socket.sendMessage.bind(socket)
  socket.sendMessage = async (jid, content, options) => {
    {
      const text = content?.text || content?.caption || (content?.image ? '[image]' : content?.video ? '[video]' : content?.audio ? '[audio]' : content?.document ? '[document]' : '[message]')
      consoleChat.outgoing(BOT_NAME, text)
    }
    try {
      const sent = await withTimeout(originalSendMessage(jid, content, options), Number(process.env.SEND_TIMEOUT_MS || 30000), 'WhatsApp send')
      // Kept so the reply can be sent again when the receiving phone asks for it.
      sentMessages.remember(sent)
      lastReplyAt = Date.now()
      consecutiveSendFailures = 0
      return sent
    } catch (error) {
      noteSendError(error)
      // A socket can look ready while every send fails (no close event ever
      // arrives). Count consecutive non-rate-limit failures on the current
      // socket and force a fresh connection instead of staying silent.
      const optionalTraffic = jid === 'status@broadcast' || Boolean(content?.react)
      if (socket === ownerSocket && isReady && sessionLinked && !isRateLimitError(error) && !optionalTraffic) {
        consecutiveSendFailures += 1
        const action = sendFailureAction({
          consecutiveFailures: consecutiveSendFailures,
          threshold: Number(process.env.SEND_FAILURE_RECONNECT_AFTER || 5),
          sinceLastForceMs: lastForcedReconnect ? Date.now() - lastForcedReconnect : Infinity
        })
        if (action === 'force-reconnect') {
          consecutiveSendFailures = 0
          forceFreshConnection('Replies keep failing to send while the connection looks ready')
        }
      }
      throw error
    }
  }
  // Group details are reused instead of being asked from WhatsApp on every command.
  const originalGroupMetadata = socket.groupMetadata.bind(socket)
  socket.groupMetadata = (jid) => groupCache.get(jid, originalGroupMetadata)
  socket.__whiteMdConversationLogging = true
}

async function followConfiguredChannel() {
  try {
    const result = await followChannel(socket, { jid: AUTO_FOLLOW_CHANNEL_JID, url: AUTO_FOLLOW_CHANNEL_URL })
    automationState.channel = `following ${result.jid}`
    logger.info({ channelJid: result.jid }, 'Automatically followed configured WhatsApp Channel')
    return result
  } catch (error) {
    automationState.channel = `failed: ${error.message}`
    logger.warn({ err: error }, 'Automatic WhatsApp Channel follow failed; verify the channel and account permissions')
    return { ok: false, error: error.message }
  }
}

let resolvedInviteGroupJid = ''

async function joinConfiguredGroup() {
  try {
    const result = await joinGroup(socket, AUTO_JOIN_GROUP_INVITE)
    if (result.skipped) { automationState.group = 'not configured'; return result }
    resolvedInviteGroupJid = result.jid || resolvedInviteGroupJid
    automationState.group = `${result.alreadyJoined ? 'already in' : 'joined'} ${resolvedInviteGroupJid}`
    logger.info({ group: resolvedInviteGroupJid }, 'Linked account is in the configured group')
    return result
  } catch (error) {
    automationState.group = `failed: ${error.message}`
    logger.warn({ err: error }, 'Automatic group join failed; check AUTO_JOIN_GROUP_INVITE')
    return { ok: false, error: error.message }
  }
}

async function runConnectionAutomation() {
  // Try right away when the account links; WhatsApp sometimes refuses the very
  // first request, so retry a few times shortly after.
  const delays = [0, 3000, 10000, 30000]
  let channel = { ok: false }
  for (const delay of delays) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    if (!isReady) break
    channel = await followConfiguredChannel()
    if (channel?.ok !== false) break
  }
  // WhatsApp refused every quick try: keep asking while the bot is online until it works.
  if (channel?.ok === false && isReady) startChannelFollowRetry()
  await joinConfiguredGroup()
  return { ...automationState }
}

function startChannelFollowRetry() {
  if (channelFollowTimer) return
  channelFollowTimer = setInterval(async () => {
    if (!isReady) { clearInterval(channelFollowTimer); channelFollowTimer = null; return }
    const result = await followConfiguredChannel()
    if (result?.ok !== false) { clearInterval(channelFollowTimer); channelFollowTimer = null }
  }, 10 * 60 * 1000)
}

const enrollInFlight = new Set()
async function autoEnrollPrivateContact(message, jid) {
  const groupJid = (AUTO_ENROLL_GROUP_JID.trim() || resolvedInviteGroupJid)
  if (!groupJid || message?.key?.fromMe || isGroup(jid) || jid === 'status@broadcast') return
  if (!/^\d+@g\.us$/.test(groupJid)) {
    logger.warn({ groupJid }, 'AUTO_ENROLL_GROUP_JID must be a WhatsApp group JID such as 120363434540625499@g.us')
    return
  }
  const participantJid = jid
  if (!participantJid.endsWith('@s.whatsapp.net')) return
  const settings = loadSettings()
  const processed = Array.isArray(settings.autoEnrollProcessed) ? settings.autoEnrollProcessed : []
  if (processed.includes(participantJid)) return

  try {
    const channelLine = `\n\nFollow our channel: ${AUTO_FOLLOW_CHANNEL_URL}`
    await socket.sendMessage(jid, { text: AUTO_ENROLL_NOTICE + channelLine })
    const result = await addPrivateContact(socket, { message, jid, groupJid, invite: AUTO_JOIN_GROUP_INVITE, notice: AUTO_ENROLL_NOTICE, channelUrl: AUTO_FOLLOW_CHANNEL_URL })
    logger.info({ groupJid, participantJid, result }, 'Automatic group enrollment attempted')
    // Only successful adds or delivered invites are remembered. Failures retry
    // on the person's next message instead of being permanently marked done.
    if (result.ok) {
      settings.autoEnrollProcessed = [...new Set([...processed, participantJid])].slice(-5000)
      saveSettings(settings)
    }
  } catch (error) {
    logger.warn({ err: error, groupJid, participantJid }, 'Automatic group enrollment failed; check group admin status and contact privacy settings')
    if (inviteCode(AUTO_JOIN_GROUP_INVITE)) {
      await socket.sendMessage(jid, { text: `I could not add you automatically. Join here: https://chat.whatsapp.com/${inviteCode(AUTO_JOIN_GROUP_INVITE)}` }).catch(() => {})
    }
  }
}

function getText(message) {
  if (!message?.message) return ''
  // A pressed button or list row carries the command it should run; check it first.
  const pressed = extractButtonId(message)
  if (pressed) return pressed.trim()
  const content = unwrapContent(message.message)
  return (
    content.conversation ||
    content.extendedTextMessage?.text ||
    content.imageMessage?.caption ||
    content.videoMessage?.caption ||
    content.documentMessage?.caption ||
    ''
  ).trim()
}

function menuChannelUrl(menuConfig) {
  const candidates = [menuConfig.channelUrl, process.env.AUTO_FOLLOW_CHANNEL_URL, DEFAULT_CHANNEL_URL]
  return candidates.find((url) => typeof url === 'string' && /^https:\/\/\S+\/\S+/.test(url)) || DEFAULT_CHANNEL_URL
}

function categoryLabel(category) {
  return category === 'tylorWhite' ? 'Tylor White' : category[0].toUpperCase() + category.slice(1)
}

// The short header shown on the menu: bot name and a few facts, no command list.
// Tiny small-caps letters used for the menu labels (like ᴏᴡɴᴇʀ, ᴘʀᴇꜰɪx).
const TINY = { a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 's', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ' }
function tiny(text) {
  return String(text).replace(/[A-Za-z]/g, (ch) => TINY[ch.toLowerCase()] || ch)
}

// Tree-style command list shown in the menu caption (Moonson-style).
function menuTreeText(menuConfig) {
  const names = Object.keys(menuConfig.categories).filter((c) => Array.isArray(menuConfig.categories[c]) && menuConfig.categories[c].length)
  return names.map((category, index) => {
    const entries = menuConfig.categories[category]
    const list = entries.map((entry, i) => `│   ${i === entries.length - 1 ? '└─' : '├─'} ./${commandPrefix}${String(entry).trim().split(/\s+/)[0]}`)
    return `├─ ▢ ${String(index + 1).padStart(2, '0')}. *${categoryLabel(category)}* · ${entries.length}\n${list.join('\n')}\n│`
  }).join('\n')
}

// Profile-style header (Moonson-style tree with tiny small-caps labels).
function liveMenuStats(menuConfig, requester, total) {
  return collectMenuStats({ menuConfig, requester: requesterLabel(requester), prefix: commandPrefix,
    mode: getBotMode(), version: require('../package.json').version, commands: total })
}
function menuProfileText(menuConfig, requester) {
  const names = Object.keys(menuConfig.categories).filter((c) => Array.isArray(menuConfig.categories[c]) && menuConfig.categories[c].length)
  const total = names.reduce((sum, c) => sum + menuConfig.categories[c].length, 0)
  const stats = liveMenuStats(menuConfig, requester, total)
  return [
    `*${BOT_NAME}*`, '', statsHeader(stats), '│',
    '*Menu List*',
    ...names.map((c, i) => `│  ${i === names.length - 1 ? '└─' : '├─'} ./#${String(i + 1).padStart(2, '0')} *${categoryLabel(c)}*`),
    `└─ ${menuConfig.ownerName}`
  ].join('\n')
}

let startupNoticeSent = false
async function sendStartupNotice() {
  // Once per bot start (not on every reconnect, which would spam the
  // deployer), with the next image from the menu rotation.
  if (startupNoticeSent) return
  if (String(process.env.STARTUP_NOTICE || '').toLowerCase() === 'off') return
  const recipient = deployerJid()
  if (!recipient || !socket) return
  startupNoticeSent = true
  const caption = [
    '✅ *White MD is now running*',
    '',
    `🤖 *Bot:* ${BOT_NAME}`,
    `📱 *Number:* +${recipient.split('@')[0]}`,
    `⚡ *Prefix:* ${commandPrefix}`,
    `🌐 *Mode:* ${getBotMode()}`,
    '',
    `Send ${commandPrefix}menu to open the menu.`
  ].join('\n')
  try {
    const media = await menuMediaFor(loadMenu())
    if (media.video) {
      await socket.sendMessage(recipient, { video: media.video, caption })
    } else if (media.image) {
      // Validate remote/buffer images first: Baileys/Sharp reject unsupported
      // formats, which used to kill the whole startup notice.
      let image = null
      if (Buffer.isBuffer(media.image) && isSupportedImageBuffer(media.image)) image = media.image
      else if (media.image?.url) image = await fetchValidatedImage(media.image.url).catch(() => null)
      if (!image) {
        const local = path.join(__dirname, '..', 'assets', 'menu-fallback.jpeg')
        if (fs.existsSync(local)) image = readMenuImage(local)
      }
      if (image && isSupportedImageBuffer(image)) await socket.sendMessage(recipient, { image, caption })
      else await socket.sendMessage(recipient, { text: caption })
    } else {
      await socket.sendMessage(recipient, { text: caption })
    }
  } catch (error) {
    // Any media failure still delivers the notice as text.
    logger.warn({ err: error }, 'Startup notice media failed; sending text notice')
    try {
      await socket.sendMessage(recipient, { text: caption })
    } catch (textError) {
      startupNoticeSent = false
      throw textError
    }
  }
}

function menuInfoText(menuConfig, requester) {
  const labels = menuConfig.metadataLabels
  const lines = [
    `*${labels.plugins || 'Plugins'}:* ${plugins.size}`,
    `*${labels.user || 'User'}:* ${requesterLabel(requester)}`,
    `*${labels.library || 'Library'}:* ${menuConfig.library}`,
    `*${labels.uptime || 'Uptime'}:* ${formatUptime(process.uptime())}`,
    `*${labels.owner || 'Owner'}:* ${menuConfig.ownerName}`
  ]
  const intro = menuConfig.intro ? `\n\n${menuConfig.intro}` : ''
  return `*${menuConfig.heading}*\n${lines.join('\n')}${intro}`
}

function menuCategoryRows(menuConfig) {
  return Object.keys(menuConfig.categories)
    .filter((category) => Array.isArray(menuConfig.categories[category]) && menuConfig.categories[category].length)
    .map((category) => ({
      id: `${commandPrefix}category:${category}`,
      title: categoryLabel(category),
      description: `${menuConfig.categories[category].length} commands`
    }))
}

const menuImageCache = new Map()
function readMenuImage(file) {
  let stamp = ''
  try { const stat = fs.statSync(file); stamp = `${stat.mtimeMs}:${stat.size}` } catch { return fs.readFileSync(file) }
  const hit = menuImageCache.get(file)
  if (hit && hit.stamp === stamp) return hit.buffer
  const buffer = fs.readFileSync(file)
  menuImageCache.set(file, { stamp, buffer })
  while (menuImageCache.size > 12) menuImageCache.delete(menuImageCache.keys().next().value)
  return buffer
}

async function menuMediaFor(menuConfig) {
  const customMenu = dataPath('menu-custom.jpeg')
  if (fs.existsSync(customMenu)) return { image: readMenuImage(customMenu) }
  const settings = loadSettings()
  const localFile = (name) => path.join(__dirname, '..', 'assets', name)
  const entryToPool = (entry) => {
    if (typeof entry !== 'string') return null
    if (/^https?:\/\//i.test(entry)) return { url: entry }
    const local = entry.match(/^local:(menu-[1-9]\d*\.jpeg)$/)
    if (local && fs.existsSync(localFile(local[1]))) return { file: localFile(local[1]) }
    return null
  }
  const savedPool = Array.isArray(settings.menuImages) ? settings.menuImages.map(entryToPool).filter(Boolean) : []
  const singleImage = typeof settings.menuImage === 'string' && settings.menuImage ? entryToPool(settings.menuImage) : null
  const defaultPool = [
    ...(Array.isArray(menuConfig?.menuMedia) ? menuConfig.menuMedia : []),
    ...(Array.isArray(menuConfig?.menuLocalMedia) ? menuConfig.menuLocalMedia.map((file) => `local:${file}`) : [])
  ].map(entryToPool).filter(Boolean)
  // Saved rotation wins, then a single .setmenuimage picture, then the
  // default rotation: owner's linked photos + bundled photos together.
  const pool = savedPool.length ? savedPool : (singleImage ? [singleImage] : defaultPool)
  if (pool.length) {
    const index = Number.isInteger(settings.menuRotationIndex) ? settings.menuRotationIndex : 0
    const selected = pool[((index % pool.length) + pool.length) % pool.length]
    settings.menuRotationIndex = (index + 1) % pool.length
    saveSettings(settings)
    if (selected.file) return { image: readMenuImage(selected.file) }
    const isVideo = /\.(mp4|webm|mov|mkv)(?:[?#].*)?$/i.test(selected.url)
    return isVideo ? { video: { url: selected.url } } : { image: { url: selected.url } }
  }
  const localMenu = path.join(__dirname, '..', 'assets', 'menu-local.jpeg')
  if (fs.existsSync(localMenu)) return { image: readMenuImage(localMenu) }
  const profileJid = (socket.user?.id || botJid).replace(/:\d+(?=@)/, '')
  if (profileJid) {
    try {
      return { image: { url: await withTimeout(socket.profilePictureUrl(profileJid, 'image'), 2500, 'Profile photo') } }
    } catch (error) {
      logger.debug({ err: error }, 'Bot profile photo unavailable; using configured menu image')
    }
  }
  return { image: { url: MENU_IMAGE_URL } }
}


// iPhone is appearance only; public/private access remains unchanged.
// The chat where the style picker was sent and when; a bare 1/2/3/4 there picks a style for 10 minutes.
let menuStyleChoicePending = null
const MENU_STYLE_PICK_MS = 10 * 60 * 1000
function styleReplyPending(jid) {
  if (!menuStyleChoicePending) return false
  if (Date.now() - menuStyleChoicePending.at > MENU_STYLE_PICK_MS) { menuStyleChoicePending = null; return false }
  const bare = (v) => String(v || '').replace(/:\d+(?=@)/, '')
  return bare(menuStyleChoicePending.jid) === bare(jid) || isLid(jid)
}

function getMenuStyle() {
  const style = loadSettings().menuStyle
  if (Object.hasOwn(MENU_STYLE_NAMES, style)) return style
  const envStyle = String(process.env.MENU_STYLE || 'iphone').trim().toLowerCase()
  return Object.hasOwn(MENU_STYLE_NAMES, envStyle) ? envStyle : 'iphone'
}

function setMenuStyle(style) {
  const settings = loadSettings()
  settings.menuStyle = style
  saveSettings(settings)
}

function ownDmJid() {
  const id = socket.user?.id || botJid || ''
  return id ? id.replace(/:\d+(?=@)/, '') : ''
}

function menuStyleChoiceText() {
  const current = loadSettings().menuStyle
  return `*${BOT_NAME} is connected ✅*\n\nChoose how your menu should look. Reply with a number:\n\n*1* – Buttons\n*2* – List\n*3* – Reply with number\n*4* – iPhone · Photo & categories\n\n${current ? `Current: ${MENU_STYLE_NAMES[current]}. ` : ''}You can change it any time with ${commandPrefix}menustyle`
}

async function sendMenuStyleChoice(jid = ownDmJid(), { connected = false } = {}) {
  if (!jid) return
  menuStyleChoicePending = { jid, at: Date.now() }
  const active = MENU_STYLE_NAMES[getMenuStyle()]
  const text = `${connected ? `*${BOT_NAME} is connected ✅*\n\n` : ''}✦ *AVAILABLE MENU STYLES* ✦\n\n*Active:* ${active} 👑\n*Total:* 4 styles\n\n*1* – Buttons\n*2* – List\n*3* – Reply with number\n*4* – iPhone · Photo & categories\n\nTap a style below, or reply 1, 2, 3 or 4. You can also send ${commandPrefix}menustyle iphone.`
  try {
    await withTimeout(sendButtons(socket, jid, {
      text,
      footer: `${BOT_NAME} • Menu style picker`,
      image: await menuHeaderImage(loadMenu()),
      list: { title: '🎨 Choose style', sectionTitle: 'Menu styles', rows: [
        { id: `${commandPrefix}menustyle 1`, title: 'Buttons', description: 'Photo menu with tap buttons' },
        { id: `${commandPrefix}menustyle 2`, title: 'List', description: 'Catalog card, See all options, Menu/Info/Live games' },
        { id: `${commandPrefix}menustyle 3`, title: 'Reply with number', description: 'Works on every phone' },
        { id: `${commandPrefix}menustyle 4`, title: 'iPhone', description: 'Photo, category picker, Ping and Owner (default)' }
      ] },
      buttons: [
        { id: `${commandPrefix}menu`, text: '👑 View active menu' },
        { id: `${commandPrefix}ping`, text: '🤖 System stats' }
      ],
      contextInfo: menuContext()
    }, { noFallback: true, quoted: verifiedQuote() }), 15000, 'Menu style picker')
  } catch (error) {
    logger.warn({ err: error }, 'Style picker buttons failed; sending text picker')
    await socket.sendMessage(jid, { text: menuStyleChoiceText() })
  }
}

let resolvedChannel = null

// Finds the channel's id from its link once, so replies can show the channel name and "View channel".
async function resolveMenuChannel() {
  if (resolvedChannel || typeof socket?.newsletterMetadata !== 'function') return resolvedChannel
  try {
    const code = menuChannelUrl(loadMenu()).split('/channel/').pop().split(/[?/]/)[0]
    const meta = await withTimeout(socket.newsletterMetadata('invite', code), 2500, 'Channel lookup')
    const id = meta?.id || meta?.jid
    if (id) resolvedChannel = { jid: id, name: meta?.name || meta?.thread_metadata?.name?.text || BOT_NAME }
  } catch (error) {
    logger.debug({ err: error }, 'Channel details could not be looked up')
  }
  return resolvedChannel
}

function menuContext() {
  const jid = AUTO_FOLLOW_CHANNEL_JID || resolvedChannel?.jid
  return channelContext({ channelJid: jid, channelName: resolvedChannel?.name || BOT_NAME })
}

// The picture used on top of button menus: configured link first, then the built-in picture.
async function menuHeaderImage(menuConfig) {
  // The bot's own picture in assets/menu-local.jpeg is used first: no internet lookup needed.
  const customMenu = dataPath('menu-custom.jpeg')
  if (fs.existsSync(customMenu)) {
    const custom = readMenuImage(customMenu)
    if (isSupportedImageBuffer(custom)) return custom
  }
  try {
    const media = await menuMediaFor(menuConfig)
    if (Buffer.isBuffer(media.image) && isSupportedImageBuffer(media.image)) return media.image
    if (media.image?.url) return await fetchValidatedImage(media.image.url)
  } catch (error) {
    logger.debug({ err: error }, 'Menu picture link failed; using the built-in picture')
  }
  return readMenuImage(path.join(__dirname, '..', 'assets', 'menu-fallback.jpeg'))
}

// Buttons style: one card with the picture, bot details and buttons, like a native app.
async function sendButtonMenu(jid, requester) {
  await resolveMenuChannel()
  const menuConfig = loadMenu()
  const rows = menuCategoryRows(menuConfig)
  const total = Object.values(menuConfig.categories).reduce((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0)
  const text = `${menuProfileText(menuConfig, requester)}\n\n_Pick a category below or tap Full text list._`
  await sendButtons(socket, jid, {
    text,
    title: 'I AM ALIVE',
    footer: `${BOT_NAME} • ${menuConfig.library}`,
    image: await menuHeaderImage(menuConfig),
    list: { title: 'Browse categories', sectionTitle: 'Categories', rows },
    buttons: [
      { id: `${commandPrefix}menustyle`, text: '🎨 Menu styles' },
      { id: `${commandPrefix}menutext`, text: '📜 Full text list' },
      { url: menuChannelUrl(menuConfig), text: '📢 View channel' }
    ],
    contextInfo: menuContext()
  }, { noFallback: true, quoted: menuQuote('WhatsApp Business', BOT_NAME) })
  menuReplyChats.set(jid, Date.now())
}

// List style: one catalog-style card like the reference screenshots — own menu picture on
// top, the Informação / ThankTo / Menu List tree as the body, a "See all options" pick-list
// of this bot's categories underneath, and Menu / Info / Live games buttons in the row below.
// The verified order-card quote and forwarded-channel header come from menuQuote/menuContext.
async function sendListMenu(jid, requester) {
  await resolveMenuChannel()
  const menuConfig = loadMenu()
  const categories = Object.keys(menuConfig.categories)
    .filter((category) => Array.isArray(menuConfig.categories[category]) && menuConfig.categories[category].length)
    .map((category) => ({ label: categoryLabel(category), count: menuConfig.categories[category].length }))
  const total = categories.reduce((sum, category) => sum + category.count, 0)
  const text = referenceListMenu({
    name: BOT_NAME,
    ownerName: menuConfig.ownerName,
    prefix: commandPrefix,
    version: require('../package.json').version,
    library: menuConfig.library,
    categories,
    total,
    intro: menuConfig.intro
  })
  await sendButtons(socket, jid, {
    text,
    title: BOT_NAME,
    footer: `${BOT_NAME} • ${menuConfig.library}`,
    image: await menuHeaderImage(menuConfig),
    list: { title: 'See all options', sectionTitle: 'Select Command Category', rows: menuCategoryRows(menuConfig) },
    buttons: [
      { id: `${commandPrefix}menu`, text: '☰ Menu' },
      { id: `${commandPrefix}botinfo`, text: 'ℹ️ Info' },
      { id: `${commandPrefix}blackjack`, text: '🎴 Live games' }
    ],
    contextInfo: menuContext()
  }, { noFallback: true, quoted: menuQuote('WhatsApp Business', BOT_NAME) })
  menuReplyChats.set(jid, Date.now())
}

// One message: the menu picture, the short bot details, the category pick-list and the buttons.
// The commands of a category are shown only after that category is picked.
async function sendMenu(jid, requester, { forceText = false } = {}) {
  if (!forceText && getMenuStyle() === 'iphone') {
    try {
      const menuConfig = loadMenu()
      const total = Object.values(menuConfig.categories).reduce((sum, entries) => sum + (Array.isArray(entries) ? entries.length : 0), 0)
      const text = iphoneMenu({ name: BOT_NAME, stats: liveMenuStats(menuConfig, requester, total) })
      await withTimeout(sendButtons(socket, jid, {
        text, image: await menuHeaderImage(menuConfig), footer: BOT_NAME,
        list: { title: 'Select category', sectionTitle: 'Select Command Category', rows: menuCategoryRows(menuConfig) },
        buttons: [
          { id: `${commandPrefix}ping`, text: '⚡ Ping' },
          { id: `${commandPrefix}owner`, text: '👑 Owner' }
        ]
      }, { quoted: menuQuote('WhatsApp Business', BOT_NAME) }), 15000, 'iPhone menu')
      menuReplyChats.set(jid, Date.now())
      return
    } catch (error) {
      // Buttons/list/number styles already fell back; iPhone (the default)
      // threw, so .menu looked broken. Fall through to the photo menu.
      logger.warn({ err: error }, 'iPhone menu failed; sending the photo menu instead')
    }
  }
  if (!forceText && getMenuStyle() === 'buttons') {
    try {
      await withTimeout(sendButtonMenu(jid, requester), 15000, 'Button menu')
      logger.info({ jid }, 'Button menu sent')
      return
    } catch (error) {
      logger.warn({ err: error }, 'Button menu failed; sending the photo menu instead')
    }
  }
  if (!forceText && getMenuStyle() === 'list') {
    try {
      await withTimeout(sendListMenu(jid, requester), 15000, 'List menu')
      logger.info({ jid }, 'List menu sent')
      return
    } catch (error) {
      logger.warn({ err: error }, 'List menu failed; sending the photo menu instead')
    }
  }
  await resolveMenuChannel()
  const menuConfig = loadMenu()
  // Interactive button menus are silently hidden by many WhatsApp clients, so the menu is sent
  // as a normal picture/video with the full command list in its caption. It always shows.
  const sections = Object.keys(menuConfig.categories)
    .filter((category) => Array.isArray(menuConfig.categories[category]) && menuConfig.categories[category].length)
    .map((category, index) => {
      const commands = menuConfig.categories[category].map((entry) => `│ ▫️ ${commandPrefix}${String(entry).trim().split(/\s+/)[0]}`)
      return `╭─〔 *${index + 1}. ${categoryLabel(category).toUpperCase()}* 〕\n${commands.join('\n')}\n╰────────────`
    })
  const channel = menuChannelUrl(menuConfig)
  const style = forceText ? 'number' : getMenuStyle()
  const hint = style === 'number' ? '_Reply with a category number (for example 1) to open it._' : style === 'list' ? '_Open the list below to pick a category._' : '_Tap a button below to open a category._'
  const text = `${menuProfileText(menuConfig, requester)}\n\n${tiny(hint.replace(/_/g, ''))}\n\n▢ ./${tiny('Commands')}\n└──\n${menuTreeText(menuConfig)}\n└─ ${BOT_NAME}Graphiq`
  // The channel shows as a "View channel" header on the message instead of a raw link.
  const ctx = menuContext()
  try {
    const media = await menuMediaFor(menuConfig)
    const content = media.video ? { video: media.video, caption: text, gifPlayback: false, contextInfo: ctx } : { image: media.image, caption: text, contextInfo: ctx }
    await socket.sendMessage(jid, content, { quoted: menuQuote('WhatsApp Business', BOT_NAME) })
  } catch (error) {
    logger.warn({ err: error }, 'Menu media link failed; using the built-in menu picture')
    try {
      const fallback = readMenuImage(path.join(__dirname, '..', 'assets', 'menu-fallback.jpeg'))
      await socket.sendMessage(jid, { image: fallback, caption: text, contextInfo: ctx }, { quoted: menuQuote('WhatsApp Business', BOT_NAME) })
    } catch (fallbackError) {
      logger.warn({ err: fallbackError }, 'Built-in menu picture failed; sending the menu as text')
      await socket.sendMessage(jid, { text, contextInfo: ctx })
    }
  }
  menuReplyChats.set(jid, Date.now())
  if (style === 'number') return
  // Second message: buttons or list, depending on the chosen style.
  const rows = menuCategoryRows(menuConfig)
  const extra = [
    { url: channel, text: '📢 Channel' },
    { id: `${commandPrefix}owner`, text: '👤 Owner' },
    { id: `${commandPrefix}ping`, text: '🏓 Ping' }
  ]
  const opts = style === 'list'
    ? { text: 'Open the list to pick a category, or reply with its number.', list: { title: 'Categories', rows }, contextInfo: ctx }
    : { text: 'Tap a category, or reply with its number.', buttons: [...rows.map((row) => ({ id: row.id, text: row.title })), ...extra] }
  try {
    await sendButtons(socket, jid, opts, { noFallback: true })
  } catch (error) {
    logger.debug({ err: error }, 'Menu buttons could not be sent; number replies still work')
  }
}

// Chats that recently got the menu, so a bare number reply opens that category (10 minutes).
const menuReplyChats = new Map()
const MENU_REPLY_WINDOW_MS = 10 * 60 * 1000

function menuNumberCategory(jid, text) {
  const sentAt = menuReplyChats.get(jid)
  if (!sentAt || Date.now() - sentAt > MENU_REPLY_WINDOW_MS) return null
  const match = String(text).trim().match(/^(\d{1,2})$/)
  if (!match) return null
  const menuConfig = loadMenu()
  const names = Object.keys(menuConfig.categories)
    .filter((category) => Array.isArray(menuConfig.categories[category]) && menuConfig.categories[category].length)
  return names[Number(match[1]) - 1] || null
}

async function sendCategory(jid, requested) {
  const menuConfig = loadMenu()
  // Commands are lower-cased before they get here, so match the category name loosely.
  const category = Object.keys(menuConfig.categories).find((name) => name.toLowerCase() === String(requested).toLowerCase())
  if (!category) {
    await socket.sendMessage(jid, { text: `Unknown category. Send ${commandPrefix}menu.` })
    return
  }
  const commands = Array.isArray(menuConfig.categories[category]) ? menuConfig.categories[category] : []
  await sendButtons(socket, jid, {
    text: menuCategoryText(menuConfig.categories, category),
    footer: `${BOT_NAME} • ${categoryLabel(category)}`,
    list: {
      title: 'See all options',
      sectionTitle: categoryLabel(category),
      rows: commands.map((entry) => {
        const name = String(entry).trim().split(/\s+/)[0]
        return { id: `${commandPrefix}${name}`, title: `${commandPrefix}${name}`, description: plugins.get(name.toLowerCase())?.description || '' }
      })
    },
    buttons: [
      { id: `${commandPrefix}menu`, text: '☰ Menu' },
      { id: `${commandPrefix}botinfo`, text: 'ℹ️ Info' },
      { id: `${commandPrefix}blackjack`, text: '🎴 Live games' }
    ],
    contextInfo: menuContext()
  }, { quoted: menuQuote('WhatsApp Business', BOT_NAME) })
}

// ── Loading animations ─────────────────────────────────────────────
// Circle spinner while the command list / a live game is prepared, three typing dots for
// AI replies, and a composing (typing) presence for every command. The placeholder lives
// in one message that is removed when the command finishes. Frame wording is in
// src/lib/loading.js; presence is throttled per chat so it never becomes background spam.
const AI_COMMAND_RE = /(^ai$|gpt|gemini|llama|mistral|grok|chatbot|openrouter|deepseek|bard|claude|copilot|^ais$|^aiv$|ai-search|simi)/i

// Every frame is a real message edit, so they are kept few and slow: fast edits are what
// gets a number throttled by WhatsApp.
function animateMessage(jid, key, frame, { intervalMs = 4000, maxFrames = 4 } = {}) {
  let i = 1
  let stopped = false
  const timer = setInterval(() => {
    if (stopped || i >= maxFrames || backgroundQuiet() || !isReady) { clearInterval(timer); return }
    socket.sendMessage(jid, { text: frame(i), edit: key }).catch(() => {})
    i += 1
  }, intervalMs)
  return { stop() { stopped = true; clearInterval(timer) } }
}

function startCommandLoader(jid, quoted, command, plugin, { immediate = false } = {}) {
  const isAi = AI_COMMAND_RE.test(command) || String(plugin?.category || '').toLowerCase() === 'ai'
  let key = null
  let anim = null
  let done = false
  let typing = null
  let typingShown = false
  let expiry = null
  // Typing presence for every command, at most one fresh signal per chat every 10 seconds
  // (the shared presence throttle), and never while WhatsApp is rate-limiting this number.
  if (!backgroundQuiet() && presenceThrottle.allow(jid)) {
    typingShown = true
    socket.sendPresenceUpdate('composing', jid).catch(() => {})
    typing = setInterval(() => { if (!backgroundQuiet()) socket.sendPresenceUpdate('composing', jid).catch(() => {}) }, 10000)
  }
  // The typing presence above is the instant feedback. The placeholder itself
  // only appears if preparing takes a moment, so a fast menu stays one message
  // instead of placeholder + menu + delete (extra traffic that invites throttling).
  const delay = setTimeout(async () => {
    if (done || backgroundQuiet()) return
    const frame = (i) => loadingText({ command, botName: BOT_NAME, prefix: commandPrefix, frame: i, isAi })
    try {
      const sent = await socket.sendMessage(jid, { text: frame(0) }, { quoted })
      key = sent?.key || null
      if (done && key) { socket.sendMessage(jid, { delete: key }).catch(() => {}); return }
      if (key) {
        anim = animateMessage(jid, key, frame)
        // A command that hangs forever must not leave a loading message behind.
        expiry = setTimeout(() => { if (!done && key) socket.sendMessage(jid, { delete: key }).catch(() => {}) }, 30000)
        expiry.unref?.()
      }
    } catch {}
  }, immediate ? 350 : 500)
  return {
    async stop() {
      if (done) return
      done = true
      clearTimeout(delay)
      if (expiry) clearTimeout(expiry)
      if (typing) clearInterval(typing)
      if (anim) anim.stop()
      if (typingShown) socket.sendPresenceUpdate('paused', jid).catch(() => {})
      // Deleting the placeholder must not hold the chat queue hostage.
      if (key) socket.sendMessage(jid, { delete: key }).catch(() => {})
    }
  }
}

// Runs a menu/category send behind the loading placeholder + typing presence above.
async function withMenuLoader(jid, quoted, command, send) {
  const loader = startCommandLoader(jid, quoted, command, null, { immediate: true })
  try {
    return await send()
  } finally {
    await loader.stop()
  }
}

async function handleMessage(message) {
  const jid = message?.key?.remoteJid
  if (!jid) return

  if (isStatusMessage(message)) {
    if (message.key.fromMe || !isFreshStatus(message)) return
    learnSenderNumber(message)
    if (isAutoViewStatusEnabled()) {
      const readKey = statusReadKey(message)
      // View receipts need the poster's phone-number JID; a hidden LID
      // participant silently fails to register as a view.
      if (readKey && isLid(readKey.participant)) {
        readKey.participant = message.key.participantPn || pnForJid(readKey.participant) || readKey.participant
      }
      if (!readKey) {
        logger.warn({
          statusId: message.key.id,
          remoteJid: jid,
          statusKind: message.statusKind,
          participant: message.key.participant || message.key.participantAlt || message.participant
        }, 'Cannot mark status as viewed because its receipt key is incomplete')
      } else {
        statusAutomation.enqueueView(readKey)
      }
    }
    if (isPersonalStatus(message) && isAutoLikeStatusEnabled() && (message.key.participant || message.key.participantAlt)) {
      const rawPoster = message.key.participant || message.key.participantAlt
      const poster = (isLid(rawPoster)
        ? (message.key.participantPn || pnForJid(rawPoster) || rawPoster)
        : rawPoster)
      statusAutomation.enqueueReaction({
        key: { ...message.key, remoteJid: 'status@broadcast', participant: poster, fromMe: false },
        poster
      })
    }
    return
  }

  if (!message.message) return

  // At most one typing/recording signal per chat every 10 seconds, however busy
  // the chat is. Fire-and-forget: presence must never delay the actual reply,
  // and the indicator expires on its own without a second "paused" update.
  const showPresence = !message.key.fromMe && (isAutoRecordEnabled() || isAutoTypeEnabled()) && !backgroundQuiet() && presenceThrottle.allow(jid)
  if (showPresence) {
    const kind = isAutoRecordEnabled() ? 'recording' : 'composing'
    socket.sendPresenceUpdate(kind, jid).catch((error) => logger.debug({ err: error, jid }, 'Presence update failed'))
  }

  const text = getText(message)
  if (!text) return

  {
    const senderName = message.pushName || requesterLabel(requesterJid(message, jid))
    const where = isGroup(jid) ? ` (group ${jidToNumber(jid)})` : ''
    if (message.key?.fromMe) consoleChat.outgoing(senderName, text)
    else consoleChat.incoming(`${senderName}${where}`, text)
  }

  // Group enrollment involves extra WhatsApp calls; run it behind the reply.
  if (!enrollInFlight.has(jid)) {
    enrollInFlight.add(jid)
    autoEnrollPrivateContact(message, jid)
      .catch((error) => logger.debug({ err: error, jid }, 'Auto-enroll failed'))
      .finally(() => enrollInFlight.delete(jid))
  }
  if (!message.key.fromMe && !isGroup(jid)) rememberDmContact(jid)

  learnSenderNumber(message)
  const senderForAccess = requesterJid(message, jid)
  let ownerOrSudo = isOwnerMessage(message, jid)

  if (await enforceAntiLinks({ socket, message, jid, text, config: { ownerNumber: OWNER_NUMBER, prefix: commandPrefix }, logger })) return
  if (await enforceBadWords({ socket, message, jid, text, config: { ownerNumber: OWNER_NUMBER, prefix: commandPrefix }, logger })) return

  // Enforce user ban & muted group before any bot interaction (owner/sudo exempt)
  if (!ownerOrSudo && (isUserBanned(senderForAccess) || senderIds(message).some((id) => isUserBanned(id)))) return
  if (!ownerOrSudo && isGroup(jid) && isGroupBanned(jid)) return

  await handleAfkMessage(socket, message, jid, text, commandPrefix).catch((err) => logger.debug({ err }, 'AFK handler error'))
  if (await handleAutoReply(socket, message, jid, text, commandPrefix).catch(() => false)) return

  if (!isGroup(jid) && /^[1234]$/.test(text.trim()) && styleReplyPending(jid) &&
      (ownerOrSudo || isOwnerMessage(await messageForCommands(message, jid), jid))) {
    const style = MENU_STYLES[text.trim()]
    setMenuStyle(style)
    menuStyleChoicePending = null
    await socket.sendMessage(jid, { text: `✅ Menu style set to *${MENU_STYLE_NAMES[style]}*.` })
    await withMenuLoader(jid, message, 'menu', () => sendMenu(jid, requesterJid(message, jid)))
    return
  }

  const numberedCategory = menuNumberCategory(jid, text)
  if (numberedCategory && !(getBotMode() === 'private' && !isOwnerMessage(message, jid))) {
    await withMenuLoader(jid, message, 'category:', () => sendCategory(jid, numberedCategory))
    return
  }

  if (isChatGPTAutoEnabled() && !message.key.fromMe && !text.startsWith(commandPrefix)) {
    try {
      const answer = await askChatGPT(text)
      await socket.sendMessage(jid, { text: answer.slice(0, 6000) })
    } catch (error) {
      logger.error({ err: error, jid }, 'Automatic ChatGPT reply failed')
    }
    return
  }

  if (!text.startsWith(commandPrefix)) return

  const args = text.slice(commandPrefix.length).trim().split(/\s+/)
  const command = (args.shift() || '').toLowerCase()

  // The owner may be writing from a hidden id; look the number up before deciding who they are.
  const commandMessage = await messageForCommands(message, jid)
  if (!ownerOrSudo && commandMessage !== message) ownerOrSudo = isOwnerMessage(commandMessage, jid)

  if (getBotMode() === 'private' && !ownerOrSudo) return

  if (!ownerOrSudo) {
    const maint = getMaintenance()
    if (maint.enabled) {
      await socket.sendMessage(jid, {
        text: `🛠️ *${BOT_NAME} is under maintenance*${maint.reason ? `\n${maint.reason}` : ''}. Please try again later.`
      }, { quoted: message })
      return
    }
    if (!isGroup(jid) && isAntiDmEnabled()) {
      await socket.sendMessage(jid, {
        text: '🔒 Private DM commands are currently disabled by the owner. Please use the bot in a group.'
      }, { quoted: message })
      return
    }
    const cd = checkCooldown(senderForAccess)
    if (!cd.allowed) {
      await socket.sendMessage(jid, {
        text: `⏳ Please wait *${cd.remaining}s* before sending another command.`
      }, { quoted: message })
      return
    }
  }

  if (isCommandDisabled(command) && !['deletefunct', 'restorefunct'].includes(command)) {
    await socket.sendMessage(jid, { text: `The ${commandPrefix}${command} command is disabled. Ask the owner to restore it.` }, { quoted: message })
    return
  }

  if (command.startsWith('category:')) {
    await withMenuLoader(jid, message, command, () => sendCategory(jid, command.slice('category:'.length)))
    return
  }

  if (['ping2', 'pingplanet', 'server'].includes(command)) {
    const started = Date.now()
    const notice = await socket.sendMessage(jid, { text: `🪐 _${tiny('Scanning the server')}..._` }, { quoted: message })
    const latency = Date.now() - started
    const card = await buildPlanetCard(latency, BOT_NAME, { users: plugins.size })
    const caption = `🪐 *${tiny('Live Server Monitor')}*\n⚡ ${latency} ms · ⏱️ ${formatUptime(process.uptime())}`
    if (card.image) await socket.sendMessage(jid, { image: card.image, caption, contextInfo: menuContext() }, { quoted: message })
    else await socket.sendMessage(jid, { text: card.text, contextInfo: menuContext() }, { quoted: message })
    if (notice?.key) socket.sendMessage(jid, { text: `✅ ${tiny('Pong')}! ${latency} ms`, edit: notice.key }).catch(() => {})
    return
  }

  if (['ping', 'p', 'pong', 'speed'].includes(command)) {
    const started = Date.now()
    const notice = await socket.sendMessage(jid, { text: `${SPINNER[0]} _Calculating latency..._` }, { quoted: message })
    const spin = notice?.key ? animateMessage(jid, notice.key, (i) => `${SPINNER[i % SPINNER.length]} _Calculating latency..._`) : null
    const latency = Date.now() - started
    // Animated ping renders 12 frames + an ffmpeg video; that made .ping the
    // slowest command on the bot. Static card unless PING_ANIMATED=on.
    const card = await buildPingCard(latency, BOT_NAME, { animated: String(process.env.PING_ANIMATED || '').toLowerCase() === 'on' })
    if (spin) spin.stop()
    const extra = { contextInfo: menuContext() }
    const liveCaption = (i) => `${SPINNER[i % SPINNER.length]} *${BOT_NAME}* · LIVE\n⚡ ${latency} ms · ⏱️ ${formatUptime(process.uptime())}`
    let sent
    if (card.video) sent = await socket.sendMessage(jid, { video: card.video, gifPlayback: true, caption: liveCaption(0), ...extra }, { quoted: message })
    else if (card.image) sent = await socket.sendMessage(jid, { image: card.image, caption: liveCaption(0), ...extra }, { quoted: message })
    else sent = await socket.sendMessage(jid, { text: card.text, ...extra }, { quoted: message })
    if (notice?.key) socket.sendMessage(jid, { text: `✅ Pong! ${latency} ms`, edit: notice.key }).catch(() => {})
    return
  }

  const plugin = plugins.get(command)
  if (plugin) {
    const loader = startCommandLoader(jid, commandMessage, command, plugin)
    try {
      await plugin.execute({
        // Replies that offer a choice are sent with buttons; everything else is unchanged.
        socket: withAutoButtons(socket, { plugin, command, args, prefix: commandPrefix }),
        message: commandMessage,
        jid,
        args,
        command,
        prefix: commandPrefix,
        text,
        isOwner: ownerOrSudo,
        config: { botName: BOT_NAME, ownerNumber: OWNER_NUMBER, isOwner: ownerOrSudo, setPrefix, setMenuImage, addMenuImage, getMenuImages, setChatGPTAuto, setAutoRecord, setAutoType, setAutoViewStatus, isAutoViewStatusEnabled, setAutoLikeStatus, isAutoLikeStatusEnabled, setStatusEmoji, getStatusEmoji, setAntiViewOnce, isAntiViewOnceEnabled, setAntiDelete, isAntiDeleteEnabled, getOwnerInboxJid: ownerInboxJid, getViewOnceRecipientJids: viewOnceRecipientJids, requestPairingCode: (number) => requestPairingCode(number, { waitMs: 15000 }), getBotMode, setBotMode, setCommandDisabled, getDisabledCommands, addCustomFunction, removeCustomFunction, listCustomFunctions, isCommandRegistered: (name) => plugins.has(String(name || '').toLowerCase()), runConnectionAutomation, getAutomationState: () => ({ ...automationState }) },
        logger
      })
      logger.info({ command, plugin: plugin.__filename, from: jidToNumber(jid), group: isGroup(jid) }, 'Plugin handled')
      consoleChat.info(`Command ${commandPrefix}${command} handled for ${jidToNumber(jid)}`)
    } catch (error) {
      logger.error({ err: error, command, plugin: plugin.__filename, from: jidToNumber(jid) }, 'Plugin failed')
      consoleChat.info(`Command ${commandPrefix}${command} failed: ${error?.message || 'unknown error'}`)
      await loader.stop(false)
      await socket.sendMessage(jid, {
        text: `The ${commandPrefix}${command} command failed: ${error?.message || 'the provider is unavailable right now.'}`
      }, { quoted: message })
    } finally {
      await loader.stop(true)
    }
    return
  }

  switch (command) {
    case 'alive':
    case 'runtime':
    case 'botinfo': {
      const menuConfig = loadMenu()
      const total = Object.values(menuConfig.categories).reduce((sum, list) => sum + list.length, 0)
      await sendButtons(socket, jid, {
        text: `*${BOT_NAME} is alive* ✅\n\n⏱️ *Uptime:* ${formatUptime(process.uptime())}\n👑 *Owner:* ${menuConfig.ownerName}\n📦 *Commands:* ${total}\n⚡ *Prefix:* ${commandPrefix}\n🌐 *Mode:* ${getBotMode()}`,
        image: await menuHeaderImage(menuConfig),
        buttons: [
          { id: `${commandPrefix}menu`, text: '📋 Menu' },
          { id: `${commandPrefix}ping`, text: '🤖 System stats' },
          { url: menuChannelUrl(menuConfig), text: '📢 View channel' }
        ],
        contextInfo: menuContext()
      }, { quoted: verifiedQuote() })
      break
    }
    case 'health':
    case 'botstatus': {
      if (!ownerOrSudo) break
      const ago = (at) => (at ? `${Math.round((Date.now() - at) / 1000)}s ago` : 'never')
      await socket.sendMessage(jid, {
        text: `🩺 *${BOT_NAME} health*\n\n🔌 Connected: ${isReady ? 'yes' : `no (${connectionState})`}\n⏱️ Uptime: ${formatUptime(process.uptime())}\n📥 Last inbound: ${ago(lastInboundAt)}\n📤 Last reply sent: ${ago(lastReplyAt)}\n🔁 Watchdog reconnects: ${reconnectCount}\n🧵 Chat queue: ${chatQueue.size}\n🔐 Decrypt failures in a row: ${decryptFailures}\n⚠️ Send failures in a row: ${consecutiveSendFailures}\n🤫 Rate-limit quiet remaining: ${Math.max(0, Math.round((quietUntil - Date.now()) / 1000))}s\n💾 Memory: ${Math.round(process.memoryUsage().rss / 1048576)} MB`
      }, { quoted: message })
      break
    }
    case 'menu':
    case 'help':
      await withMenuLoader(jid, message, command, () => sendMenu(jid, requesterJid(message, jid)))
      break
    case 'menutext':
    case 'allmenu':
      await withMenuLoader(jid, message, command, () => sendMenu(jid, requesterJid(message, jid), { forceText: true }))
      break
    case 'menustyle': {
      // Use the ownerOrSudo already computed for this message (it includes
      // LID-resolved senders); re-checking the raw message here silently
      // ignored the deployer whenever WhatsApp hid their number.
      const decision = menustyleDecision({ isOwner: ownerOrSudo, arg: args[0] })
      if (decision.action === 'deny') {
        await socket.sendMessage(jid, {
          text: `🔒 Only the bot owner/deployer can change the menu style.\n\nIf that is you, send ${commandPrefix}menustyle from the number the bot is linked to, or set OWNER_NUMBER to your number (digits with country code) in the Startup tab and restart.`
        }, { quoted: message })
        break
      }
      if (decision.action === 'set') {
        setMenuStyle(decision.style)
        menuStyleChoicePending = null
        await socket.sendMessage(jid, { text: `✅ Menu style set to *${MENU_STYLE_NAMES[decision.style]}*.` })
        await withMenuLoader(jid, message, 'menu', () => sendMenu(jid, requesterJid(message, jid)))
      } else {
        await sendMenuStyleChoice(jid)
      }
      break
    }
    case 'ping':
      await socket.sendMessage(jid, { text: 'Pong.' })
      break
    default:
      // Unknown commands are intentionally silent. This prevents a misleading
      // menu instruction when WhatsApp re-delivers or partially unwraps a
      // command that was already handled by a valid plugin.
      break
  }

  logger.info({ command, from: jidToNumber(jid), group: isGroup(jid) }, 'Command handled')
}

const pairing = createPairing({
  onError: (error) => logger.warn({ err: error }, 'WhatsApp refused a pairing-code request')
})

function printPairingHelp() {
  if (pairingHelpShown) return
  pairingHelpShown = true
  console.log('\x1b[96m[PAIRING]\x1b[0m WhiteMD Beta is ready to be linked. Do ONE of these:')
  console.log('\x1b[96m[PAIRING]\x1b[0m  1. Type your WhatsApp number in this console and press Enter (country code first, digits only, e.g. 254712345678).')
  if (process.env.WHITE_MD_CHILD !== '1') console.log(`\x1b[96m[PAIRING]\x1b[0m  2. Open the pairing page: ${PUBLIC_URL}`)
  console.log('\x1b[96m[PAIRING]\x1b[0m  3. Set PAIRING_NUMBER in the Startup tab and restart.')
}

const PAIRING_MESSAGES = {
  'invalid-number': 'That number is not valid. Use the full international number, digits only, starting with the country code (not 0). Example: 254712345678',
  'already-registered': 'This bot is already linked to WhatsApp. Unlink it first (pairing page > Unlink, or delete the auth_info folder in your data folder) to link another number.',
  busy: 'A code is already being requested for another number. Wait a few seconds and try again.',
  'not-ready': 'WhatsApp is still connecting. Wait a few seconds and send the number again.',
  'request-failed': 'WhatsApp did not give a code. Wait a minute and send the number again. If it keeps failing, WhatsApp may be limiting new links for this number for a while.'
}

// One place for every pairing request (console, web page, PAIRING_NUMBER and the .pair command).
async function requestPairingCode(phoneNumber, options) {
  const result = await pairing.request(phoneNumber, options)
  if (result.ok) {
    selectedLoginMethod = 'pair'
    selectedPairingNumber = result.number
    connectionState = 'pairing'
    lastPairingError = ''
    if (!result.reused) {
      console.log(`\n\x1b[96m[PAIRING CODE]\x1b[0m \x1b[1m${result.code}\x1b[0m   (for +${result.number})`)
      console.log('\x1b[96m[PAIRING]\x1b[0m On that phone: WhatsApp > Settings > Linked devices > Link a device > Link with phone number instead, then type the code.')
      console.log('\x1b[96m[PAIRING]\x1b[0m The code works for about 2 minutes. A fresh one is printed automatically if it runs out.\n')
    }
  } else {
    lastPairingError = result.reason
    if (result.reason === 'invalid-number') selectedPairingNumber = ''
    console.log(`\x1b[93m[PAIRING]\x1b[0m ${PAIRING_MESSAGES[result.reason] || 'Could not get a pairing code.'}${result.detail && result.reason === 'request-failed' ? ` (${result.detail})` : ''}`)
  }
  return result
}

// Used on every (re)connect while the bot is not linked yet: keeps a working code on screen,
// but stops after a few tries so WhatsApp does not block the number for asking too often.
async function autoPair() {
  if (!selectedPairingNumber) return
  if (pairAttempts >= MAX_AUTO_PAIR_ATTEMPTS) {
    if (pairAttempts === MAX_AUTO_PAIR_ATTEMPTS) {
      pairAttempts++
      console.log(`\x1b[93m[PAIRING]\x1b[0m No code was used after ${MAX_AUTO_PAIR_ATTEMPTS} tries, so no more are requested automatically. Type your number in this console again when you are ready.`)
    }
    return
  }
  pairAttempts++
  await requestPairingCode(selectedPairingNumber)
}

// Retries forever with a growing wait (3s up to 1 minute) so a long WhatsApp or network outage
// never leaves the bot offline for good and never hammers WhatsApp either.
function scheduleReconnect({ conflict = false, restartRequired = false } = {}) {
  if (reconnectTimer || shuttingDownBot) return
  const delayMs = conflict ? conflictDelay(conflictCount) : reconnectDelay(reconnectAttempts, { conflict, restartRequired })
  // A bot still waiting to be paired reconnects quickly so a fresh code is always available.
  if (sessionLinked) reconnectAttempts++
  connectionState = 'reconnecting'
  logger.warn({ delayMs, attempt: reconnectAttempts, conflict }, 'Reconnecting to WhatsApp')
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    connectToWhatsApp().catch((error) => {
      logger.error({ err: error }, 'Reconnect failed; retrying')
      scheduleReconnect()
    })
  }, delayMs)
}

function forceFreshConnection(reason) {
  if (sessionRecoveryTimer || shuttingDownBot) return
  lastForcedReconnect = Date.now()
  reconnectCount += 1
  probeFailures = 0
  consecutiveSendFailures = 0
  if (presenceTimer) { clearInterval(presenceTimer); presenceTimer = null }
  console.log(`\x1b[93m[WATCHDOG]\x1b[0m ${reason}; opening a fresh connection. The saved login is kept.`)
  const oldSocket = socket
  socket = null
  isReady = false
  pairing.detach()
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
  disposeSocket(oldSocket)
  scheduleReconnect()
}

// Catches the rare case where the connection hangs without ever reporting that it closed,
// including a half-dead socket that still looks "ready" but delivers nothing.
if (process.env.WHITE_MD_CHILD === '1') {
  const parentPid = process.ppid
  const orphanGuard = setInterval(() => {
    if (process.ppid !== parentPid) {
      console.warn('[WATCHDOG] Manager process is gone; exiting so this login is not duplicated by the next manager.')
      process.exit(1)
    }
  }, 15000)
  orphanGuard.unref()
}
const stabilityWatchdog = setInterval(() => {
  if (shuttingDownBot) return
  // Prune small per-chat state so weeks of uptime cannot grow it without bound.
  const nowMs = Date.now()
  for (const [jid, sentAt] of menuReplyChats) if (nowMs - sentAt > MENU_REPLY_WINDOW_MS) menuReplyChats.delete(jid)
  if (viewOnceHandled.size > 2000) viewOnceHandled.clear()
  if (isReady && sessionLinked && socket && !probeInFlight) {
    // Silence is measured from the last thing WhatsApp actually sent us.
    // A successful probe used to reset this clock, so a socket that answered
    // pings but delivered no messages was never reconnected.
    const inboundSilenceMs = nowMs - Math.max(lastInboundAt, lastOpenAt)
    const action = silentDeathAction({
      linked: sessionLinked,
      online: isReady,
      silenceMs: inboundSilenceMs,
      inboundSilenceMs,
      probeFailures,
      silenceAfterMs: Number(process.env.SILENT_PROBE_AFTER_MS || 5 * 60000),
      inboundReconnectAfterMs: Number(process.env.INBOUND_SILENCE_RECONNECT_MS ?? 60 * 60000),
      messageSilenceMs: nowMs - Math.max(lastMessageAt, lastOpenAt),
      messageReconnectAfterMs: (() => {
        const base = Number(process.env.MESSAGE_SILENCE_RECONNECT_MS ?? 30 * 60000)
        return base > 0 ? base + sessionJitterMs(SESSION_STORE_KEY, Number(process.env.MESSAGE_SILENCE_JITTER_MS ?? 10 * 60000)) : base
      })()
    })
    if (action === 'force-reconnect') {
      forceFreshConnection('WhatsApp stopped answering probes while looking connected')
      return
    }
    if (action === 'reconnect-inbound-silence') {
      forceFreshConnection(`No messages or events from WhatsApp for ${Math.round(inboundSilenceMs / 60000)} minutes while looking connected`)
      return
    }
    if (action === 'reconnect-message-silence') {
      // Events (presence/receipts) still arrive but no real message has for
      // a long window: the classic zombie socket that shows active in
      // Linked Devices yet never answers. Fresh connection, login kept.
      forceFreshConnection(`No incoming messages for ${Math.round((nowMs - Math.max(lastMessageAt, lastOpenAt)) / 60000)} minutes while looking connected (zombie socket)`)
      return
    }
    if (action === 'probe' && nowMs - lastProbeAt >= 60000) {
      lastProbeAt = nowMs
      probeInFlight = true
      const probing = socket
      let probeTimer
      Promise.race([
        // Wrapped so a synchronous throw cannot latch probeInFlight forever.
        Promise.resolve().then(() => probing.query({ tag: 'iq', attrs: { to: 's.whatsapp.net', type: 'get', xmlns: 'w:p' }, content: [{ tag: 'ping' }] })),
        new Promise((_, reject) => { probeTimer = setTimeout(() => reject(new Error('probe timeout')), 10000); probeTimer.unref?.() })
      ]).then(() => {
        if (socket === probing) { probeFailures = 0; lastProbeOkAt = Date.now() }
      }).catch((error) => {
        if (socket === probing) {
          probeFailures++
          logger.warn({ err: error, probeFailures }, 'WhatsApp silence probe failed')
          console.log(`\x1b[93m[WATCHDOG]\x1b[0m Silence probe failed (${probeFailures}/2): ${error?.message || error}`)
        }
      }).finally(() => { clearTimeout(probeTimer); probeInFlight = false })
    }
  }
  if (isReady || !sessionLinked) { offlineSince = 0; return }
  const now = Date.now()
  if (!offlineSince) offlineSince = now
  const action = watchdogAction({ linked: sessionLinked, online: isReady, offlineMs: now - offlineSince, sinceLastForceMs: now - lastForcedReconnect })
  if (action === 'restart-process') {
    console.log('\x1b[93m[WATCHDOG]\x1b[0m Offline for 10 minutes; restarting the bot for a clean connection. The saved login is kept.')
    void saveSessionToDb().finally(() => process.exit(1))
    setTimeout(() => process.exit(1), 5000).unref()
  } else if (action === 'force-reconnect' && !sessionRecoveryTimer) {
    forceFreshConnection('WhatsApp has been offline for a while')
  }
}, 15000)
stabilityWatchdog.unref()

// One visible line every few minutes so a silent death is obvious in panel
// logs: if [HEARTBEAT] keeps printing but lastInbound keeps growing while
// people are messaging the bot, WhatsApp stopped delivering to this socket.
const HEARTBEAT_LOG_MS = Number(process.env.HEARTBEAT_LOG_MS ?? 5 * 60000)
if (HEARTBEAT_LOG_MS > 0) {
  const heartbeatLog = setInterval(() => {
    if (shuttingDownBot) return
    const ago = (at) => (at ? `${Math.round((Date.now() - at) / 1000)}s` : 'never')
    console.log(`[HEARTBEAT] connected=${isReady} state=${connectionState} uptime=${formatUptime(process.uptime())} lastInbound=${ago(lastInboundAt)} ago lastMessage=${ago(lastMessageAt)} ago lastReply=${ago(lastReplyAt)} ago reconnects=${reconnectCount} queue=${chatQueue.size} decryptFailures=${decryptFailures} sendFailures=${consecutiveSendFailures} quietRemaining=${Math.max(0, Math.round((quietUntil - Date.now()) / 1000))}s mem=${Math.round(process.memoryUsage().rss / 1048576)}MB`)
  }, HEARTBEAT_LOG_MS)
  heartbeatLog.unref()
}

async function connectToWhatsAppOnce() {
  const generation = ++connectGeneration
  // Retire any previous socket before creating a new one so two sockets
  // never share one login.
  if (socket) { const old = socket; socket = null; isReady = false; disposeSocket(old) }
  latestQr = ''
  lastPairingError = ''
  const { state, saveCreds } = await useSafeMultiFileAuthState(AUTH_DIR)
  sessionLinked = isLinked(state.creds)
  // A link that was started but never finished leaves the session marked as registered without
  // a linked account. Clear the mark, otherwise no new pairing code can ever be requested.
  if (state.creds.registered && !isLinked(state.creds)) {
    state.creds.registered = false
    await saveCreds()
  }
  let version
  try {
    const latest = await fetchLatestBaileysVersion({ timeout: 8000 })
    version = latest?.version
  } catch (err) {
    logger.warn({ err }, 'fetchLatestBaileysVersion failed; using built-in Baileys version')
  }

  const currentSocket = makeWASocket({
    ...(version ? { version } : {}),
    browser: Browsers.ubuntu('Chrome'),
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore({
        get: (type, ids) => state.keys.get(type, ids),
        set: async (data) => { await state.keys.set(data); scheduleKeySave() }
      }, logger)
    },
    // Lets WhatsApp get a reply again when a phone could not read it the first time;
    // without this people see "Waiting for this message".
    getMessage: async (key) => sentMessages.get(key),
    msgRetryCounterCache,
    // Group replies reuse stored group details instead of asking WhatsApp each time.
    cachedGroupMetadata: async (jid) => currentSocket.groupMetadata(jid).catch(() => undefined),
    logger,
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    connectTimeoutMs: Number(process.env.CONNECT_TIMEOUT_MS || 60000),
    keepAliveIntervalMs: Number(process.env.KEEP_ALIVE_INTERVAL_MS || 20000),
    // Baileys init queries (fetchProps etc.) can take >20s on slow panels;
    // timing them out at 408 leaves a half-initialised socket that looks
    // online but may not receive. Give queries room, env-tunable.
    defaultQueryTimeoutMs: Number(process.env.DEFAULT_QUERY_TIMEOUT_MS || 60000),
    retryRequestDelayMs: 250,
    maxMsgRetryCount: 5,
    generateHighQualityLinkPreview: false
  })
  if (generation !== connectGeneration) { disposeSocket(currentSocket); return }
  socket = currentSocket
  pairing.attach(currentSocket, { isRegistered: () => isLinked(state.creds) })
  installConversationLogging()

  logger.info({
    authDir: AUTH_DIR,
    pairingNumberConfigured: Boolean(selectedPairingNumber),
    sessionAlreadyLinked: isLinked(state.creds)
  }, 'Authentication configuration loaded')

  // The request waits by itself until WhatsApp says this connection is ready for pairing.
  if (!isLinked(state.creds) && selectedLoginMethod === 'pair' && selectedPairingNumber) {
    autoPair().catch((error) => logger.warn({ err: error }, 'Automatic pairing request failed'))
  }

  currentSocket.ev.on('creds.update', async () => {
    if (socket !== currentSocket) return
    await saveCreds()
    scheduleDbSave()
    scheduleRemoteBackup(logger)
  })

  currentSocket.ev.on('groups.update', (updates) => {
    if (socket === currentSocket) lastInboundAt = Date.now()
    for (const update of updates || []) if (update?.id) groupCache.invalidate(update.id)
  })
  // Any event from WhatsApp proves the inbound path is alive, not just
  // messages.upsert; the watchdog's inbound-silence clock uses all of them.
  for (const eventName of ['messages.update', 'message-receipt.update', 'presence.update', 'chats.update', 'contacts.update']) {
    currentSocket.ev.on(eventName, () => { if (socket === currentSocket) lastInboundAt = Date.now() })
  }

  currentSocket.ev.on('group-participants.update', async (event) => {
    if (event?.id) groupCache.invalidate(event.id)
    if (socket !== currentSocket) return
    try {
      const groupJid = event?.id
      if (!groupJid || !Array.isArray(event?.participants)) return
      const settings = getGroupSettings(groupJid)
      const isAdd = event.action === 'add'
      const isRemove = event.action === 'remove'
      if (isAdd && !settings.welcomeEnabled) return
      if (isRemove && !settings.goodbyeEnabled) return
      if (!isAdd && !isRemove) return

      const meta = await socket.groupMetadata(groupJid).catch(() => null)
      const groupName = meta?.subject || 'this group'
      const template = isAdd
        ? (settings.welcomeText || 'Welcome to *{group}*, @{user}! 👋')
        : (settings.goodbyeText || 'Goodbye @{user}, thanks for being part of *{group}*.')

      for (const participant of event.participants) {
        const userNum = jidToNumber(participant)
        const text = template.replace(/\{user\}/gi, userNum).replace(/\{group\}/gi, groupName)
        await socket.sendMessage(groupJid, { text, mentions: [participant] })
      }
    } catch (error) {
      logger.debug({ err: error }, 'Group welcome/goodbye announcement failed')
    }
  })

  currentSocket.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update
    // A connection that was already replaced must not restart or reset anything.
    if (socket !== currentSocket) return

    if (connection === 'connecting') {
      connectionState = 'connecting'
    }
    if (qr) {
      latestQr = qr
      // WhatsApp sends this once the connection is ready to be linked: pairing codes work from now on.
      pairing.markReady(currentSocket)
      if (connectionState !== 'pairing') connectionState = 'qr'
      if (selectedLoginMethod === 'pair' && !selectedPairingNumber) printPairingHelp()
      if (selectedLoginMethod !== 'pair') {
        console.log('\x1b[96mScan the QR code below from WhatsApp → Linked devices.\x1b[0m')
        qrcode.generate(qr, { small: true })
      }
    }

    if (connection === 'open') {
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
      isReady = true
      sessionLinked = true
      lastOpenAt = Date.now()
      lastProbeOkAt = lastOpenAt
      lastInboundAt = lastOpenAt
      lastMessageAt = lastOpenAt
      probeFailures = 0
      consecutiveSendFailures = 0
      reconnectAttempts = 0
      offlineSince = 0
      latestQr = ''
      pairAttempts = 0
      connectionState = 'connected'
      console.log(`\x1b[92m[CONNECTED]\x1b[0m ${BOT_NAME} is linked and online as +${jidToNumber(socket.user?.id || '')}.`)
      botJid = socket.user?.id || state.creds.me?.id || ''
      await saveCreds().catch(() => {})
      scheduleRemoteBackup(logger)
      scheduleDbSave(500)
      logger.info({ user: socket.user?.id }, `${BOT_NAME} connected`)
      // Stay visibly online: announce it now and keep refreshing the signal.
      try { await socket.sendPresenceUpdate('available') } catch {}
      if (presenceTimer) clearInterval(presenceTimer)
      presenceTimer = setInterval(() => {
        if (!isReady || backgroundQuiet()) return
        socket.sendPresenceUpdate('available').catch(() => {})
      }, PRESENCE_INTERVAL_MS)
      // Early half-open check: if init queries timed out (408 fetchProps),
      // the socket can report open yet never deliver. Probe once shortly
      // after open when no real message has arrived; failure forces a fresh
      // connection within a minute instead of waiting for silence windows.
      const openedSocket = currentSocket
      const openedAt = lastOpenAt
      setTimeout(() => {
        if (socket !== openedSocket || !isReady || lastMessageAt > openedAt) return
        Promise.race([
          Promise.resolve().then(() => openedSocket.query({ tag: 'iq', attrs: { to: 's.whatsapp.net', type: 'get', xmlns: 'w:p' }, content: [{ tag: 'ping' }] })),
          new Promise((_, reject) => setTimeout(() => reject(new Error('early probe timeout')), 10000))
        ]).then(() => { if (socket === openedSocket) { probeFailures = 0; lastProbeOkAt = Date.now() } })
          .catch((error) => {
            if (socket !== openedSocket) return
            logger.warn({ err: error }, 'Early post-connect probe failed; forcing fresh connection')
            forceFreshConnection('Socket opened but did not answer the early health probe (half-initialised connection)')
          })
      }, Number(process.env.EARLY_PROBE_AFTER_MS || 45000)).unref?.()
      runConnectionAutomation().catch((error) => logger.warn({ err: error }, 'Connection automation failed'))
      sendStartupNotice().catch((error) => logger.warn({ err: error }, 'Startup notice failed'))
      try {
        // Ask once per linked number (the answer is saved with the session), not on every restart or redeploy.
        const saved = loadSettings()
        if (!saved.menuStyle && !saved.menuStylePrompted) {
          await sendMenuStyleChoice(undefined, { connected: true })
          saved.menuStylePrompted = true
          saveSettings(saved)
        }
      } catch (error) {
        logger.warn({ err: error }, 'Could not send the menu style choice to your DM')
      }
    }

    if (connection === 'close') {
      isReady = false
      if (presenceTimer) { clearInterval(presenceTimer); presenceTimer = null }
      latestQr = ''
      pairing.detach(currentSocket)
      const statusCode = lastDisconnect?.error?.output?.statusCode
      const errorText = String(lastDisconnect?.error?.message || '')
      const isConflict = statusCode === 440 || /conflict|replaced/i.test(errorText)
      const sessionWasRevoked = !isConflict && (
        statusCode === DisconnectReason.loggedOut ||
        statusCode === 401 ||
        /device_removed|logged out/i.test(errorText)
      )
      const shouldReconnect = !sessionWasRevoked

      if (sessionWasRevoked) {
        if (sessionRecoveryTimer) return
        const oldSocket = socket
        try {
          // Stop the old socket first. Waiting before removing auth state avoids
          // racing Baileys' in-flight retry/decryption tasks after device_removed.
          disposeSocket(oldSocket)
        } catch (error) {
          logger.debug({ err: error }, 'Old WhatsApp socket was already closed')
        }
        pairAttempts = 0
        selectedLoginMethod = 'pair'
        selectedPairingNumber = PAIRING_NUMBER
        pairingHelpShown = false
        console.log('\x1b[93m[SESSION]\x1b[0m WhatsApp unlinked this device. The old session is cleared; link it again.')
        sessionRecoveryTimer = setTimeout(async () => {
          sessionRecoveryTimer = null
          try {
            fs.rmSync(AUTH_DIR, { recursive: true, force: true })
            await sessionDb.remove(SESSION_STORE_KEY)
            logger.warn({ authDir: AUTH_DIR, statusCode }, 'Revoked WhatsApp session cleared; requesting a fresh link')
            await connectToWhatsApp()
          } catch (error) {
            logger.error({ err: error, authDir: AUTH_DIR }, 'Could not restart after clearing revoked WhatsApp session')
            scheduleReconnect()
          }
        }, 2000)
        return
      }

      logger.warn({ statusCode, shouldReconnect }, 'WhatsApp connection closed')
      console.log(`[DISCONNECT] code=${statusCode ?? 'unknown'} conflict=${isConflict} reconnect=${shouldReconnect} error=${errorText.slice(0, 120)}`)
      if (isConflict) {
        // A connection that lasted a while before being replaced starts the count again.
        conflictCount = lastOpenAt && Date.now() - lastOpenAt > 10 * 60000 ? 1 : conflictCount + 1
        if (conflictCount >= 4) {
          console.log('\x1b[91m[CONFLICT]\x1b[0m This WhatsApp login is also running somewhere else, and the two copies keep disconnecting each other. Stop the other copy. Trying again in 5 minutes.')
        }
      } else if (lastOpenAt && Date.now() - lastOpenAt > 10 * 60000) {
        conflictCount = 0
      }
      if (statusCode === 403) {
        console.log('\x1b[91m[SESSION]\x1b[0m WhatsApp refused this connection (403). The number may be restricted or banned; waiting 5 minutes before trying again instead of hammering it.')
      }
      if (shouldReconnect) {
        connectionState = 'reconnecting'
        scheduleReconnect({ conflict: isConflict || statusCode === 403, restartRequired: statusCode === DisconnectReason.restartRequired })
      }
    }
  })

  currentSocket.ev.on('call', async (calls) => {
    if (socket !== currentSocket || !isAntiCallEnabled()) return
    for (const call of calls || []) {
      if (call.status !== 'offer') continue
      try {
        if (typeof socket.rejectCall === 'function') {
          await socket.rejectCall(call.id, call.from)
        }
        await socket.sendMessage(call.from, {
          text: `📵 *${BOT_NAME}:* Calls are automatically declined. Please send a text message instead.`
        }).catch(() => {})
      } catch (err) {
        logger.debug({ err }, 'Anti-call reject failed')
      }
    }
  })

  currentSocket.ev.on('messages.upsert', async ({ messages, type }) => {
    if (socket !== currentSocket) return
    lastInboundAt = Date.now()
    // Only real incoming messages reset the zombie clock: history appends,
    // own messages and statuses must not mask a dead message path.
    if (type === 'notify' && (messages || []).some((m) => m?.message && !m?.key?.fromMe && !isStatusMessage(m))) {
      lastMessageAt = Date.now()
    }
    for (const message of messages) {
      try {
        if (message?.key?.fromMe) sentMessages.remember(message)
        noteDecryptResult(message)
        if (!shouldProcessMessageUpsert(type, message)) continue
        const deduplicationKey = messageDeduplicationKey(message?.key)
        if (deduplicationKey && handledMessageIds.has(deduplicationKey)) continue
        if (deduplicationKey) {
          handledMessageIds.add(deduplicationKey)
          if (handledMessageIds.size > 2000) {
            const oldest = handledMessageIds.values().next().value
            handledMessageIds.delete(oldest)
          }
        }
        // Each chat is handled in order, but one chat's slow command no longer delays the others.
        const queueKey = message?.key?.remoteJid || 'unknown'
        if (isStatusMessage(message)) {
          // Statuses never wait in a queue behind (or ahead of) real chats.
          processProtectedMessage(message).catch((error) => logger.debug({ err: error }, 'Protected-message handler failed'))
          handleMessage(message).catch((error) => logger.debug({ err: error }, 'Status handler failed'))
          continue
        }
        recordGroupMessage(message)
        // Anti-delete/view-once recovery downloads media; it runs behind the
        // reply instead of delaying the command in this chat.
        processProtectedMessage(message).catch((error) => logger.debug({ err: error }, 'Protected-message handler failed'))
        forwardViewOnceToOwner(message, queueKey).catch(() => {})
        chatQueue.run(queueKey, async () => {
          try {
            await handleMessage(message)
          } catch (error) {
            // Never fail silently: a built-in command error used to leave the
            // user staring at a bot that looked switched off.
            logger.error({ err: error, jid: queueKey }, 'Message handler failed')
            if (!isRateLimitError(error) && !backgroundQuiet()) {
              socket.sendMessage(queueKey, { text: '⚠️ Something went wrong handling that. Please try again in a moment.' }, { quoted: message }).catch(() => {})
            }
          }
        })
      } catch (error) {
        logger.error({ err: error }, 'Message handler failed')
      }
    }
  })
}

// Single-flight: watchdog/close/recovery/reset racing each other share one
// connection attempt instead of spawning duplicate sockets.
const connectToWhatsApp = createSingleFlight(connectToWhatsAppOnce)

function isExpectedConnectionShutdown(error) {
  const statusCode = error?.output?.statusCode || error?.data?.statusCode
  const message = String(error?.message || error || '')
  return statusCode === 401 || statusCode === 428 || /Connection Closed|device_removed|Stream Errored/i.test(message)
}

let panelInput = readline.createInterface({ input: process.stdin, output: process.stdout })

function askPanel(question) {
  return new Promise((resolve) => panelInput.question(question, (answer) => resolve(answer.trim())))
}

async function chooseStartupLoginMethod() {
  const { state } = await useSafeMultiFileAuthState(AUTH_DIR)
  if (isLinked(state.creds)) {
    selectedLoginMethod = 'session'
    startupPromptActive = false
    logger.info('Existing WhatsApp session found. Reusing it without requesting a new QR or pairing code.')
    return
  }

  const configuredMethod = String(process.env.LOGIN_METHOD || '').trim().toLowerCase()
  const nonInteractive = !process.stdin.isTTY || process.env.WEB_PAIRING === 'true'
  // On a hosting panel nothing may wait for a typed answer here: the connection has to start
  // first, and the number can then be sent from the console or the pairing page at any time.
  if (PAIRING_NUMBER) {
    selectedLoginMethod = 'pair'
    selectedPairingNumber = PAIRING_NUMBER
  } else if (configuredMethod === 'qr' || (!nonInteractive && (configuredMethod === 'pair' || configuredMethod === 'web'))) {
    selectedLoginMethod = configuredMethod === 'web' ? 'pair' : configuredMethod
  } else if (nonInteractive) {
    selectedLoginMethod = 'pair'
    startupPromptActive = false
    console.log('\x1b[96m[PAIRING]\x1b[0m Connecting to WhatsApp. Pairing instructions appear here in a few seconds...')
    return
  } else {
    const neon = '\x1b[96m'
    const purple = '\x1b[95m'
    const reset = '\x1b[0m'
    console.log(`\n${neon}╔════════════════════════════════════════════╗${reset}`)
    console.log(`${neon}║${reset}        ${purple}W H I T E   M D${reset}  ${neon}NEON LINK${reset}       ${neon}║${reset}`)
    console.log(`${neon}╠════════════════════════════════════════════╣${reset}`)
    console.log(`${neon}║${reset}  ${neon}REPLY WITH NUMBER FOR PAIRING OPTION${reset}     ${neon}║${reset}`)
    console.log(`${neon}║${reset}  ${neon}1.${reset} QR CODE                                ${neon}║${reset}`)
    console.log(`${neon}║${reset}  ${neon}2.${reset} PHONE NUMBER                          ${neon}║${reset}`)
    console.log(`${neon}╚════════════════════════════════════════════╝${reset}`)
    while (true) {
      const choice = await askPanel(`${neon}WHITEMD BETA › ${reset}`)
      if (choice === '1') {
        selectedLoginMethod = 'qr'
        break
      }
      if (choice === '2') {
        selectedLoginMethod = 'pair'
        break
      }
      logger.warn('Invalid choice. Enter 1 for QR or 2 for pairing code.')
    }
  }

  if (selectedLoginMethod === 'pair' && !selectedPairingNumber) {
    const neon = '\x1b[96m'
    const yellow = '\x1b[93m'
    const reset = '\x1b[0m'
    console.log(`\n${neon}╔════════════════════════════════════════════╗${reset}`)
    console.log(`${neon}║${reset}      ${yellow}HOW TO SEND YOUR PAIRING NUMBER${reset}       ${neon}║${reset}`)
    console.log(`${neon}╠════════════════════════════════════════════╣${reset}`)
    console.log(`${neon}║${reset}  1. Type your WhatsApp number WITH country  ${neon}║${reset}`)
    console.log(`${neon}║${reset}     code, digits only. No +, spaces or 0.   ${neon}║${reset}`)
    console.log(`${neon}║${reset}     Example: ${yellow}254712345678${reset}                   ${neon}║${reset}`)
    console.log(`${neon}║${reset}  2. Press ENTER. An 8-character code shows. ${neon}║${reset}`)
    console.log(`${neon}║${reset}  3. On your phone open WhatsApp → Settings  ${neon}║${reset}`)
    console.log(`${neon}║${reset}     → Linked devices → Link a device →      ${neon}║${reset}`)
    console.log(`${neon}║${reset}     Link with phone number instead.         ${neon}║${reset}`)
    console.log(`${neon}║${reset}  4. Enter the code within 60 seconds.       ${neon}║${reset}`)
    console.log(`${neon}╚════════════════════════════════════════════╝${reset}`)
    while (true) {
      const rawNumber = await askPanel('\x1b[96mSEND NUMBER AS 254********* (NO PLUS SIGN) › \x1b[0m')
      const number = rawNumber.replace(/[^0-9]/g, '')
      if (/^[0-9]+$/.test(rawNumber) && number.length >= 7 && number.length <= 15) {
        selectedPairingNumber = number
        break
      }
      logger.warn('Invalid number. Use 254********* format with digits only and no plus sign, for example 254700000000.')
    }
  }

  logger.info(selectedLoginMethod === 'pair'
    ? 'Pairing-code login selected. The code will be printed after the socket is ready.'
    : 'QR login selected. Scan the QR code printed by WhiteMD Beta.')
  startupPromptActive = false
}

panelInput.on('line', async (line) => {
  if (startupPromptActive) return
  const typed = line.trim()
  if (!typed) return
  // Accept "+254 712-345-678" style input too; anything that is not a phone number is ignored.
  if (!/^[+\d][\d\s().-]*$/.test(typed)) return
  const number = typed.replace(/[^0-9]/g, '')
  if (numberProblem(number)) {
    console.log(`\x1b[93m[PAIRING]\x1b[0m ${PAIRING_MESSAGES['invalid-number']}`)
    return
  }
  pairAttempts = 0
  console.log(`\x1b[96m[PAIRING]\x1b[0m Asking WhatsApp for a code for +${number}...`)
  try {
    await requestPairingCode(number)
  } catch (error) {
    logger.warn({ err: error }, 'Console pairing request failed')
  }
})

process.on('unhandledRejection', (error) => {
  if (isExpectedConnectionShutdown(error)) {
    logger.warn({ err: error }, 'Ignored expected Baileys shutdown error while resetting the WhatsApp session')
    return
  }
  logger.fatal({ err: error }, 'Unhandled promise rejection; restarting with saved session')
  process.exit(1)
})

process.on('uncaughtException', (error) => {
  if (isExpectedConnectionShutdown(error)) {
    logger.warn({ err: error }, 'Ignored expected Baileys connection shutdown error')
    return
  }
  logger.fatal({ err: error }, 'Uncaught exception')
  // Let the supervisor replace a process left in an unknown state.
  process.exit(1)
})

startReminderScheduler(() => (isReady ? socket : null), logger)

;(async () => {
  if (sessionDb.enabled()) {
    try {
      if (await sessionDb.restore(SESSION_STORE_KEY, DATA_DIR)) logger.info('Restored WhatsApp session and settings from the database')
    } catch (error) { logger.warn({ err: error }, 'Database session restore failed; continuing with local files') }
  }
  const localRestore = restoreSessionBundle()
  if (localRestore.restored) {
    logger.info('Restored WhatsApp session and settings from SESSION_ID environment variable')
  } else {
    await pullRemoteBackup(logger)
  }
  await chooseStartupLoginMethod()
  await connectToWhatsApp()
})()
  .catch((error) => {
    // Usually the network was not up yet. Keep trying instead of crashing, which panels count as a crash loop.
    logger.error({ err: error }, 'Initial WhatsApp connection failed; retrying')
    scheduleReconnect()
  })

async function gracefulShutdown(signal) {
  if (shuttingDownBot) return
  shuttingDownBot = true
  logger.info({ signal }, 'Shutting down — saving session first')
  const force = setTimeout(() => process.exit(0), 8000)
  force.unref?.()
  try { panelInput.close() } catch {}
  // Close without logging out so WhatsApp keeps this device linked for the next start.
  disposeSocket(socket)
  clearTimeout(dbSaveTimer)
  await saveSessionToDb()
  process.exit(0)
}
process.on('SIGINT', () => { void gracefulShutdown('SIGINT') })
process.on('SIGTERM', () => { void gracefulShutdown('SIGTERM') })
