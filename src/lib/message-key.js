'use strict'

function messageDeduplicationKey(key) {
  if (!key?.remoteJid || !key?.id) return null
  return JSON.stringify([key.remoteJid, key.participant || '', key.id])
}

module.exports = { messageDeduplicationKey }
