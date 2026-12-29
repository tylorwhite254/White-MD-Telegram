'use strict'

// Baileys is required lazily so the pure detection helpers can be tested
// (and loaded) without the full dependency tree installed.

const WRAPPERS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage', 'editedMessage', 'deviceSentMessage']
const MEDIA = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio', documentMessage: 'document' }

function unwrap(message) {
  let current = message || {}
  let wasViewOnce = false
  for (let i = 0; i < 6; i += 1) {
    const key = WRAPPERS.find((name) => current?.[name]?.message)
    if (!key) break
    if (key.startsWith('viewOnce')) wasViewOnce = true
    current = current[key].message
  }
  return { content: current || {}, wasViewOnce }
}

// Returns { type, media } for view-once media, or null.
function findViewOnce(message, { requireFlag = true } = {}) {
  const { content, wasViewOnce } = unwrap(message)
  const type = Object.keys(MEDIA).find((name) => content[name])
  if (!type) return null
  const media = content[type]
  if (requireFlag && !wasViewOnce && !media.viewOnce) return null
  return { type, media }
}

// Finds the contextInfo of any message type (text, image caption, ephemeral...).
// Breadth-first so the outer message's own contextInfo (the reply .vv was sent
// as) wins over any contextInfo nested inside the quoted message itself.
function findContextInfo(message) {
  const { content } = unwrap(message)
  const queue = [content]
  for (let depth = 0; depth < 4 && queue.length; depth += 1) {
    const next = []
    for (const node of queue) {
      if (!node || typeof node !== 'object') continue
      for (const value of Object.values(node)) {
        if (!value || typeof value !== 'object') continue
        if (value.contextInfo?.quotedMessage) return value.contextInfo
        next.push(value)
      }
    }
    queue.length = 0
    queue.push(...next)
  }
  // Fall back to any contextInfo at all (older shapes without quotedMessage).
  for (const value of Object.values(content || {})) {
    if (value && typeof value === 'object' && value.contextInfo) return value.contextInfo
  }
  return null
}

// Rebuilds the quoted message's key from a reply's contextInfo so Baileys can
// ask the sender's phone to re-upload expired view-once media. Without a key
// (stanzaId + participant) downloadMediaMessage cannot request a re-upload,
// and the raw media URL is usually already expired by the time .vv is used.
function quotedMessageKey(context, jid, meJid = '') {
  if (!context?.stanzaId) return null
  const participant = context.participant || undefined
  const userPart = (jid) => String(jid || '').split('@')[0].split(':')[0]
  const fromMe = Boolean(participant && meJid && userPart(participant) === userPart(meJid))
  return {
    remoteJid: context.remoteJid || jid,
    id: context.stanzaId,
    ...(participant ? { participant } : {}),
    fromMe
  }
}

// Expired/already-opened view-once media fails with 403/404/410 from the
// media CDN; anything else is a transient download problem worth retrying.
function isExpiredMediaError(error) {
  const status = error?.output?.statusCode || error?.statusCode || error?.response?.status
  if ([403, 404, 410].includes(Number(status))) return true
  return /\b(403|404|410)\b|expired|not found|gone/i.test(String(error?.message || error || ''))
}

async function downloadOnce({ type, media }, { message, socket, logger, baileys }) {
  // Preferred path: Baileys can ask the sender's phone to re-upload media
  // whose download link has expired, which the raw stream download cannot.
  // View-once URLs expire fast, so this is the path that makes .vv work.
  if (message && socket && typeof socket.updateMediaMessage === 'function' && typeof baileys.downloadMediaMessage === 'function') {
    try {
      const buffer = await baileys.downloadMediaMessage(message, 'buffer', {}, {
        logger: logger || undefined,
        reuploadRequest: socket.updateMediaMessage
      })
      if (buffer?.length) return buffer
      throw new Error('View-once media downloaded empty')
    } catch (error) {
      // Fall through to the direct stream download, but remember the
      // re-upload error: it is the more meaningful one if both fail.
      try {
        return await streamDownload({ type, media }, baileys)
      } catch {
        throw error
      }
    }
  }
  return streamDownload({ type, media }, baileys)
}

async function streamDownload({ type, media }, baileys) {
  const stream = await baileys.downloadContentFromMessage(media, MEDIA[type])
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  const buffer = Buffer.concat(chunks)
  if (!buffer.length) throw new Error('View-once media downloaded empty')
  return buffer
}

async function downloadViewOnce(found, { message = null, socket = null, logger = null, baileys = null, timeoutMs = 0, retries = 0, retryDelayMs = 1500 } = {}) {
  const lib = baileys || require('@whiskeysockets/baileys')
  let lastError
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const download = downloadOnce(found, { message, socket, logger, baileys: lib })
      if (!timeoutMs) return await download
      let timer
      try {
        return await Promise.race([
          download,
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('View-once download timed out')), timeoutMs); timer.unref?.() })
        ])
      } finally {
        clearTimeout(timer)
      }
    } catch (error) {
      lastError = error
      if (attempt < retries) await new Promise((resolve) => { const t = setTimeout(resolve, retryDelayMs); t.unref?.() })
    }
  }
  throw lastError
}

function buildPayload({ type, media }, buffer, caption) {
  const payload = {}
  if (type === 'imageMessage') payload.image = buffer
  if (type === 'videoMessage') payload.video = buffer
  if (type === 'audioMessage') { payload.audio = buffer; payload.ptt = Boolean(media.ptt); payload.mimetype = media.mimetype || 'audio/ogg; codecs=opus' }
  if (type === 'documentMessage') { payload.document = buffer; payload.fileName = media.fileName || 'white-md-file'; payload.mimetype = media.mimetype || 'application/octet-stream' }
  const text = [caption, media.caption].filter(Boolean).join('\n\n')
  if (text && type !== 'audioMessage') payload.caption = text
  return payload
}

module.exports = { unwrap, findViewOnce, findContextInfo, quotedMessageKey, isExpiredMediaError, downloadViewOnce, buildPayload }
