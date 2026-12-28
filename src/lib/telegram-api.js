'use strict'

// Minimal Telegram Bot API client (no extra packages). Uses long polling, so no webhook or public URL is needed.
const TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim()
const BASE = `https://api.telegram.org/bot${TOKEN}`
const FILE_BASE = `https://api.telegram.org/file/bot${TOKEN}`

function enabled() { return /^\d+:[\w-]{20,}$/.test(TOKEN) }

async function call(method, params = {}, timeoutMs = 30000) {
  const r = await fetch(`${BASE}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(timeoutMs)
  })
  const body = await r.json().catch(() => ({}))
  if (!body.ok) {
    const err = new Error(`Telegram ${method} failed: ${body.description || r.status}`)
    err.retryAfter = body.parameters?.retry_after
    throw err
  }
  return body.result
}

/** Sends a file (Buffer) as a document. */
async function sendDocument(chatId, filename, buffer, caption = '') {
  const form = new FormData()
  form.append('chat_id', String(chatId))
  if (caption) form.append('caption', caption.slice(0, 1000))
  form.append('disable_notification', 'true')
  form.append('document', new Blob([buffer]), filename)
  const r = await fetch(`${BASE}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) })
  const body = await r.json().catch(() => ({}))
  if (!body.ok) throw new Error(`Telegram sendDocument failed: ${body.description || r.status}`)
  return body.result
}

/** Sends a multipart request (for photos and other uploads). files: { field: { name, buffer } } */
async function callForm(method, fields = {}, files = {}) {
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) form.append(k, typeof v === 'string' ? v : JSON.stringify(v))
  for (const [k, f] of Object.entries(files)) form.append(k, new Blob([f.buffer]), f.name)
  const r = await fetch(`${BASE}/${method}`, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) })
  const body = await r.json().catch(() => ({}))
  if (!body.ok) throw new Error(`Telegram ${method} failed: ${body.description || r.status}`)
  return body.result
}

async function downloadFile(fileId) {
  const f = await call('getFile', { file_id: fileId })
  const r = await fetch(`${FILE_BASE}/${f.file_path}`, { signal: AbortSignal.timeout(60000) })
  if (!r.ok) throw new Error(`Telegram file download failed: ${r.status}`)
  return Buffer.from(await r.arrayBuffer())
}

function escapeHtml(s) { return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) }

module.exports = { enabled, call, callForm, sendDocument, downloadFile, escapeHtml }
