'use strict'

// Anti-delete cache: remembers messages (and proactively downloads their
// media) while anti-delete is ON, so a later delete-for-everyone can be
// recovered even though WhatsApp removes the server copy. Bounded by TTL,
// message count and total media bytes, per session (one process each), with
// media bytes + a metadata index on disk so a restart does not lose the
// window. Everything here is injectable for unit tests.

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { unwrapContent, findMedia } = require('./media-recovery')

const DEFAULTS = {
  ttlMs: 72 * 60 * 60000, // WhatsApp delete-for-everyone window is ~2 days
  maxMessages: 2000,
  maxMediaBytes: 100 * 1024 * 1024,
  maxMediaItemBytes: 25 * 1024 * 1024,
  maxConcurrentDownloads: 2
}

function cacheKey(key) {
  return `${key?.remoteJid || ''}:${key?.id || ''}`
}

function describeMessage(message) {
  const { content } = unwrapContent(message?.message || message || {})
  const text =
    content.conversation ||
    content.extendedTextMessage?.text ||
    content.imageMessage?.caption ||
    content.videoMessage?.caption ||
    content.documentMessage?.caption ||
    ''
  if (text) return { kind: findMedia(message?.message || message)?.type || 'text', text: String(text) }
  if (content.contactMessage) {
    const c = content.contactMessage
    return { kind: 'contact', text: `Contact: ${c.displayName || 'unknown'}${c.vcard ? `\n${c.vcard}` : ''}` }
  }
  if (Array.isArray(content.contactsArrayMessage?.contacts) && content.contactsArrayMessage.contacts.length) {
    return { kind: 'contact', text: content.contactsArrayMessage.contacts.map((c) => `Contact: ${c.displayName || 'unknown'}${c.vcard ? `\n${c.vcard}` : ''}`).join('\n\n') }
  }
  const loc = content.locationMessage || content.liveLocationMessage
  if (loc) {
    const label = [loc.name, loc.address].filter(Boolean).join(' — ')
    return { kind: 'location', text: `Location: ${label ? `${label}\n` : ''}https://maps.google.com/?q=${loc.degreesLatitude},${loc.degreesLongitude}` }
  }
  if (content.pollCreationMessage || content.pollCreationMessageV2 || content.pollCreationMessageV3) {
    const poll = content.pollCreationMessage || content.pollCreationMessageV2 || content.pollCreationMessageV3
    const options = (poll.options || []).map((o) => `• ${o.optionName || ''}`).join('\n')
    return { kind: 'poll', text: `Poll: ${poll.name || ''}${options ? `\n${options}` : ''}` }
  }
  if (content.stickerMessage) return { kind: 'stickerMessage', text: '[sticker]' }
  if (content.audioMessage) return { kind: 'audioMessage', text: content.audioMessage.ptt ? '[voice note]' : '[audio]' }
  if (content.imageMessage) return { kind: 'imageMessage', text: '[image]' }
  if (content.videoMessage) return { kind: 'videoMessage', text: content.videoMessage.gifPlayback ? '[GIF]' : '[video]' }
  if (content.documentMessage) return { kind: 'documentMessage', text: `[document: ${content.documentMessage.fileName || 'file'}]` }
  if (content.reactionMessage) return { kind: 'reaction', text: `Reaction: ${content.reactionMessage.text || ''}` }
  if (content.buttonsMessage) return { kind: 'buttons', text: content.buttonsMessage.contentText || '[buttons message]' }
  if (content.listMessage) return { kind: 'list', text: [content.listMessage.title, content.listMessage.description].filter(Boolean).join('\n') || '[list message]' }
  const type = Object.keys(content).find((k) => k !== 'messageContextInfo') || 'unknown'
  return { kind: type, text: `[${type.replace(/Message$/, '')} message]` }
}

function senderLabel(key, pushName, pnForJid) {
  const raw = key?.participant || key?.remoteJid || ''
  const pn = key?.participantPn || key?.senderPn || (typeof pnForJid === 'function' ? pnForJid(raw) : '')
  const number = String(pn || raw).split('@')[0].split(':')[0].replace(/[^0-9]/g, '')
  const isLid = String(raw).endsWith('@lid') && !pn
  const base = number ? (isLid ? `hidden id ${number}` : `+${number}`) : 'unknown sender'
  return pushName ? `${base} (${pushName})` : base
}

function createAntiDeleteCache(options = {}) {
  const ttlMs = options.ttlMs > 0 ? options.ttlMs : DEFAULTS.ttlMs
  const maxMessages = options.maxMessages > 0 ? options.maxMessages : DEFAULTS.maxMessages
  const maxMediaBytes = options.maxMediaBytes > 0 ? options.maxMediaBytes : DEFAULTS.maxMediaBytes
  const maxMediaItemBytes = options.maxMediaItemBytes > 0 ? options.maxMediaItemBytes : DEFAULTS.maxMediaItemBytes
  const maxConcurrent = options.maxConcurrentDownloads > 0 ? options.maxConcurrentDownloads : DEFAULTS.maxConcurrentDownloads
  const dir = options.dir || null
  const downloadMedia = options.downloadMedia || null // async (message, found) => Buffer
  const logger = options.logger || null
  const now = options.now || (() => Date.now())

  const entries = new Map() // cacheKey -> entry
  const handledRevokes = new Map() // cacheKey -> expiresAt (dedupe)
  let mediaBytes = 0
  let activeDownloads = 0
  const downloadQueue = []
  let persistTimer = null

  const indexFile = dir ? path.join(dir, 'index.json') : null
  const mediaFileFor = (key) => path.join(dir, `${crypto.createHash('sha256').update(key).digest('hex')}.bin`)

  function persist() {
    if (!dir || persistTimer) return
    persistTimer = setTimeout(() => {
      persistTimer = null
      try {
        fs.mkdirSync(dir, { recursive: true })
        const rows = [...entries.values()].map((e) => ({
          key: e.key, message: e.message, pushName: e.pushName || '',
          at: e.at, expiresAt: e.expiresAt,
          mediaBytes: e.mediaBytes || 0, mediaState: e.mediaState === 'done' ? 'done' : 'none'
        }))
        const tmp = `${indexFile}.tmp`
        fs.writeFileSync(tmp, JSON.stringify(rows))
        fs.renameSync(tmp, indexFile)
      } catch (error) { logger?.debug?.({ err: error }, 'Anti-delete cache persist failed') }
    }, 3000)
    persistTimer.unref?.()
  }

  function load() {
    if (!dir) return
    try {
      const rows = JSON.parse(fs.readFileSync(indexFile, 'utf8'))
      const t = now()
      for (const row of Array.isArray(rows) ? rows : []) {
        if (!row?.key?.id || !row?.key?.remoteJid || row.expiresAt <= t) continue
        const entry = { ...row, mediaBuffer: null }
        if (entry.mediaState === 'done') {
          const file = mediaFileFor(cacheKey(entry.key))
          if (!fs.existsSync(file)) { entry.mediaState = 'none'; entry.mediaBytes = 0 }
        }
        entries.set(cacheKey(entry.key), entry)
        mediaBytes += entry.mediaBytes || 0
      }
      evict()
    } catch { /* first run / unreadable index: start empty */ }
  }

  function removeEntry(key, entry) {
    entries.delete(key)
    mediaBytes = Math.max(0, mediaBytes - (entry.mediaBytes || 0))
    if (dir && entry.mediaState === 'done') fs.promises.unlink(mediaFileFor(key)).catch(() => {})
  }

  function evict() {
    const t = now()
    for (const [key, entry] of entries) if (entry.expiresAt <= t) removeEntry(key, entry)
    while (entries.size > maxMessages) {
      const [key, entry] = entries.entries().next().value
      removeEntry(key, entry)
    }
    // Media budget: drop oldest media first, keep the text/proto entry.
    if (mediaBytes > maxMediaBytes) {
      for (const [key, entry] of entries) {
        if (mediaBytes <= maxMediaBytes) break
        if (entry.mediaState !== 'done') continue
        mediaBytes = Math.max(0, mediaBytes - (entry.mediaBytes || 0))
        entry.mediaBytes = 0
        entry.mediaState = 'evicted'
        entry.mediaBuffer = null
        if (dir) fs.promises.unlink(mediaFileFor(key)).catch(() => {})
      }
    }
    for (const [key, expiresAt] of handledRevokes) if (expiresAt <= t) handledRevokes.delete(key)
  }

  function pumpDownloads() {
    while (activeDownloads < maxConcurrent && downloadQueue.length) {
      const job = downloadQueue.shift()
      activeDownloads += 1
      job().finally(() => { activeDownloads -= 1; pumpDownloads() })
    }
  }

  function scheduleMediaDownload(key, entry) {
    if (!downloadMedia) return
    const found = findMedia(entry.message)
    if (!found) return
    const declared = Number(found.media?.fileLength || 0)
    if (declared > maxMediaItemBytes) { entry.mediaState = 'too-large'; return }
    entry.mediaState = 'pending'
    downloadQueue.push(async () => {
      try {
        if (!entries.has(key)) return
        const buffer = await downloadMedia({ key: entry.key, message: entry.message }, found)
        if (!buffer?.length || buffer.length > maxMediaItemBytes) { entry.mediaState = buffer?.length ? 'too-large' : 'failed'; return }
        if (!entries.has(key)) return
        if (dir) {
          await fs.promises.mkdir(dir, { recursive: true })
          await fs.promises.writeFile(mediaFileFor(key), buffer)
        } else {
          entry.mediaBuffer = buffer
        }
        entry.mediaBytes = buffer.length
        entry.mediaState = 'done'
        mediaBytes += buffer.length
        evict()
        persist()
      } catch (error) {
        entry.mediaState = 'failed'
        logger?.debug?.({ err: error }, 'Anti-delete proactive media download failed')
      }
    })
    pumpDownloads()
  }

  function remember(message) {
    const key = message?.key
    if (!key?.id || !key?.remoteJid || !message?.message || message.message.protocolMessage) return null
    const ck = cacheKey(key)
    const existing = entries.get(ck)
    const at = now()
    const entry = existing || {
      key, message: message.message, pushName: message.pushName || '',
      at, expiresAt: at + ttlMs, mediaBytes: 0, mediaState: 'none', mediaBuffer: null
    }
    if (!existing) entries.set(ck, entry)
    evict()
    if (entry.mediaState === 'none') scheduleMediaDownload(ck, entry)
    persist()
    return entry
  }

  // Atomically claim a revoked message: duplicate revoke events get null.
  function claimRevoke(protocolKey) {
    const ck = cacheKey(protocolKey)
    if (!protocolKey?.id || handledRevokes.has(ck)) return null
    handledRevokes.set(ck, now() + ttlMs)
    const entry = entries.get(ck)
    if (!entry) return null
    entries.delete(ck)
    mediaBytes = Math.max(0, mediaBytes - (entry.mediaBytes || 0))
    persist()
    return entry
  }

  async function readMedia(entry) {
    if (entry.mediaBuffer?.length) return entry.mediaBuffer
    if (dir && entry.mediaState === 'done') {
      try { return await fs.promises.readFile(mediaFileFor(cacheKey(entry.key))) } catch { return null }
    }
    return null
  }

  async function discardMedia(entry) {
    if (dir && entry.mediaState === 'done') {
      await fs.promises.unlink(mediaFileFor(cacheKey(entry.key))).catch(() => {})
    }
    entry.mediaBuffer = null
  }

  function updateEdited(protocolKey, editedMessage) {
    const entry = entries.get(cacheKey(protocolKey))
    if (!entry || !editedMessage) return null
    const before = describeMessage({ message: entry.message })
    entry.message = editedMessage
    entry.expiresAt = now() + ttlMs
    persist()
    return { entry, before, after: describeMessage({ message: editedMessage }) }
  }

  function clear() {
    for (const [key, entry] of [...entries]) removeEntry(key, entry)
    entries.clear()
    mediaBytes = 0
    downloadQueue.length = 0
    persist()
  }

  load()
  return {
    remember, claimRevoke, readMedia, discardMedia, updateEdited, clear, evict,
    size: () => entries.size,
    mediaBytes: () => mediaBytes,
    get: (key) => entries.get(cacheKey(key)),
    ttlMs
  }
}

module.exports = { createAntiDeleteCache, describeMessage, senderLabel, cacheKey, DEFAULTS }
