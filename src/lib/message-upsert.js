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

function shouldProcessMessageUpsert(type, message) {
  return type === 'notify' ||
    type === 'append' ||
    isStatusMessage(message)
}

module.exports = { isPersonalStatus, isStatusMessage, shouldProcessMessageUpsert, statusReadKey }
