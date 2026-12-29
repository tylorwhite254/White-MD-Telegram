'use strict'

// Auto-status work is queued, never dropped and never bursted.
//
// Statuses arrive in bursts (especially after a reconnect). The old code used
// throttles that silently skipped every status after the first in a window,
// so autostatus/status-emoji looked broken. Here view receipts are batched
// into one readMessages call, reactions go out one at a time with a gap, and
// both pause while WhatsApp is rate-limiting instead of being thrown away.

function normalizeStatusEmoji(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  let grapheme = ''
  try {
    grapheme = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)][0]?.segment || ''
  } catch {
    grapheme = [...text][0] || ''
  }
  // One real emoji only: plain text or digits would be rejected by WhatsApp
  // as a reaction, and slicing by code units breaks ZWJ/skin-tone emoji.
  if (!grapheme || !/\p{Extended_Pictographic}/u.test(grapheme)) return ''
  return grapheme
}

function statusKeyId(key) {
  return `${key?.remoteJid || ''}|${key?.participant || ''}|${key?.id || ''}`
}

function createStatusAutomation({
  flushViews,
  react,
  isQuiet = () => false,
  logger = null,
  viewDelayMs = 2000,
  reactGapMs = 4000,
  quietRetryMs = 30000,
  retryDelayMs = 15000,
  maxAttempts = 3,
  maxViews = 500,
  maxReactions = 200
} = {}) {
  const viewQueue = new Map()
  const reactionQueue = []
  const reactionSeen = new Set()
  let viewTimer = null
  let reacting = false

  function scheduleViews(delay = viewDelayMs) {
    if (viewTimer || !viewQueue.size) return
    viewTimer = setTimeout(async () => {
      viewTimer = null
      if (!viewQueue.size) return
      if (isQuiet()) { scheduleViews(quietRetryMs); return }
      const keys = [...viewQueue.values()]
      viewQueue.clear()
      const failed = []
      try {
        await flushViews(keys)
      } catch (error) {
        // One bad receipt must not lose the rest of the batch.
        logger?.debug?.({ err: error }, 'Batched status view failed; retrying individually')
        for (const key of keys) {
          try { await flushViews([key]) } catch { failed.push(key) }
        }
      }
      // A status that arrives while the socket is reconnecting must not be
      // lost forever: requeue failures a few times before giving up.
      let requeued = false
      for (const key of failed) {
        key.__attempts = (key.__attempts || 0) + 1
        if (key.__attempts < maxAttempts) {
          viewQueue.set(statusKeyId(key), key)
          requeued = true
        } else {
          logger?.warn?.({ statusId: key.id }, 'Automatic status view failed after retries')
          console.log(`[STATUS] Could not mark status ${key.id} as viewed after ${maxAttempts} tries`)
        }
      }
      if (viewQueue.size) scheduleViews(requeued ? retryDelayMs : viewDelayMs)
    }, delay)
    viewTimer.unref?.()
  }

  async function pumpReactions() {
    if (reacting) return
    reacting = true
    try {
      while (reactionQueue.length) {
        if (isQuiet()) {
          await new Promise((resolve) => { const t = setTimeout(resolve, quietRetryMs); t.unref?.() })
          continue
        }
        const item = reactionQueue.shift()
        try {
          await react(item)
        } catch (error) {
          item.attempts = (item.attempts || 0) + 1
          if (item.attempts < maxAttempts) {
            // Socket may be mid-reconnect; try again instead of losing it.
            logger?.warn?.({ err: error, statusId: item.key?.id, attempt: item.attempts }, 'Automatic status reaction failed; will retry')
            reactionQueue.push(item)
            await new Promise((resolve) => { const t = setTimeout(resolve, retryDelayMs); t.unref?.() })
          } else {
            logger?.warn?.({ err: error, statusId: item.key?.id }, 'Automatic status reaction failed after retries')
            console.log(`[STATUS] Could not react to status ${item.key?.id} after ${maxAttempts} tries: ${error?.message || error}`)
            // Allow a re-delivered status to try again later.
            reactionSeen.delete(statusKeyId(item.key))
          }
        }
        if (reactionQueue.length && reactGapMs > 0) {
          await new Promise((resolve) => { const t = setTimeout(resolve, reactGapMs); t.unref?.() })
        }
      }
    } finally {
      reacting = false
    }
  }

  return {
    enqueueView(key) {
      if (!key?.id || !key?.remoteJid) return false
      const id = statusKeyId(key)
      if (viewQueue.has(id)) return false
      viewQueue.set(id, key)
      while (viewQueue.size > maxViews) viewQueue.delete(viewQueue.keys().next().value)
      scheduleViews()
      return true
    },
    enqueueReaction(item) {
      if (!item?.key?.id || !item?.poster) return false
      const id = statusKeyId(item.key)
      if (reactionSeen.has(id)) return false
      reactionSeen.add(id)
      while (reactionSeen.size > 2000) reactionSeen.delete(reactionSeen.values().next().value)
      reactionQueue.push(item)
      while (reactionQueue.length > maxReactions) reactionQueue.shift()
      void pumpReactions()
      return true
    },
    get pendingViews() { return viewQueue.size },
    get pendingReactions() { return reactionQueue.length }
  }
}

module.exports = { createStatusAutomation, normalizeStatusEmoji, statusKeyId }
