'use strict'

const { getGroupSettings, updateGroupSettings } = require('./group-settings')

const MAX_GROUPS = 300
const MAX_MEMBERS_PER_GROUP = 1000
const FLUSH_DELAY_MS = 5000

const countsByGroup = new Map()
const dirtyGroups = new Set()
let flushTimer = null

function normalizeParticipant(jid) {
  const value = String(jid || '').trim()
  if (!value.includes('@')) return ''
  const [user, server] = value.split('@')
  return user && server ? `${user.split(':')[0]}@${server}` : ''
}

function countsForGroup(jid) {
  if (countsByGroup.has(jid)) return countsByGroup.get(jid)
  const stored = getGroupSettings(jid).messageCounts
  const counts = stored && typeof stored === 'object' && !Array.isArray(stored) ? { ...stored } : {}
  countsByGroup.set(jid, counts)
  if (countsByGroup.size > MAX_GROUPS) {
    const oldest = countsByGroup.keys().next().value
    countsByGroup.delete(oldest)
    if (dirtyGroups.has(oldest)) flushGroup(oldest)
  }
  return counts
}

function flushGroup(jid) {
  const counts = countsByGroup.get(jid)
  if (!counts || !dirtyGroups.has(jid)) return
  updateGroupSettings(jid, { messageCounts: counts })
  dirtyGroups.delete(jid)
}

function flushGroupActivity() {
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  for (const jid of [...dirtyGroups]) flushGroup(jid)
}

function scheduleFlush() {
  if (flushTimer) return
  flushTimer = setTimeout(flushGroupActivity, FLUSH_DELAY_MS)
  flushTimer.unref?.()
}

function recordGroupMessage(message) {
  const key = message?.key || {}
  const groupJid = String(key.remoteJid || '')
  if (!groupJid.endsWith('@g.us') || key.fromMe || !message?.message) return false
  if (message.message.protocolMessage || message.message.reactionMessage) return false
  const participant = normalizeParticipant(
    key.participantPn || key.participantAlt || key.participant
  )
  if (!participant) return false

  const counts = countsForGroup(groupJid)
  if (!Object.hasOwn(counts, participant) && Object.keys(counts).length >= MAX_MEMBERS_PER_GROUP) {
    const leastActive = Object.entries(counts).sort((a, b) => a[1] - b[1])[0]?.[0]
    if (leastActive) delete counts[leastActive]
  }
  counts[participant] = Math.min(Number(counts[participant] || 0) + 1, Number.MAX_SAFE_INTEGER)
  dirtyGroups.add(groupJid)
  scheduleFlush()
  return true
}

function getTopMembers(groupJid, limit = 5) {
  const counts = countsForGroup(groupJid)
  return Object.entries(counts)
    .map(([jid, count]) => ({ jid, count: Number(count) }))
    .filter((entry) => Number.isSafeInteger(entry.count) && entry.count > 0)
    .sort((a, b) => b.count - a.count || a.jid.localeCompare(b.jid))
    .slice(0, Math.max(0, Math.min(20, Number(limit) || 5)))
}

process.once('beforeExit', flushGroupActivity)

module.exports = { flushGroupActivity, getTopMembers, normalizeParticipant, recordGroupMessage }
