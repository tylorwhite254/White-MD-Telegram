'use strict'

const zlib = require('node:zlib')

function encodeSessions(sessions) {
  return zlib.gzipSync(JSON.stringify({ version: 1, sessions }))
}

function decodeSessions(buffer) {
  const parsed = JSON.parse(zlib.gunzipSync(buffer).toString('utf8'))
  if (parsed?.version !== 1 || !parsed.sessions || typeof parsed.sessions !== 'object' || Array.isArray(parsed.sessions)) {
    throw new Error('Unsupported Telegram session backup format')
  }
  const sessions = {}
  for (const [phone, session] of Object.entries(parsed.sessions)) {
    if (!/^\d{7,15}$/.test(phone) || typeof session?.data !== 'string' || typeof session?.hash !== 'string') continue
    sessions[phone] = session
  }
  return sessions
}

module.exports = { encodeSessions, decodeSessions }
