'use strict'

function isStatusMessage(message) {
  const jid = message?.key?.remoteJid
  const kind = message?.statusKind
  return jid === 'status@broadcast' ||
    kind === 'personal' ||
    kind === 'group' ||
    message?.isGroupStatus === true ||
    Boolean(message?.message?.groupStatusMessageV2)
}

function isPersonalStatus(message) {
  return message?.key?.remoteJid === 'status@broadcast' || message?.statusKind === 'personal'
}

function statusReadKey(message) {
  const key = message?.key
  const participant = key?.participant || key?.participantAlt || message?.participant
  if (!key?.remoteJid || !key?.id || !participant || key.fromMe) return null
  return { ...key, participant, fromMe: false }
}

// Statuses expire after 24 hours. History-sync can re-deliver old ones on
// reconnect; viewing/reacting to those is pointless traffic.
function isFreshStatus(message, now = Date.now()) {
  const raw = Number(message?.messageTimestamp || 0)
  if (!raw) return true
  const at = raw > 1e12 ? raw : raw * 1000
  return now - at < 24 * 60 * 60000 && at - now < 5 * 60000
}

function shouldProcessMessageUpsert(type, message) {
  return type === 'notify' ||
    type === 'append' ||
    isStatusMessage(message)
}

module.exports = { isPersonalStatus, isStatusMessage, shouldProcessMessageUpsert, statusReadKey, isFreshStatus }
