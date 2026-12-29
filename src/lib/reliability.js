'use strict'

// Small helpers that keep a long-running bot answering: caches that stop repeated
// lookups, limits on background traffic, and a queue so one slow command cannot
// hold up every other chat.

/** Bounded cache with an expiry. Also matches the cache shape Baileys accepts. */
function createTtlCache({ ttlMs = 5 * 60000, max = 1000, now = Date.now } = {}) {
  const items = new Map()
  return {
    get(key) {
      const hit = items.get(key)
      if (!hit) return undefined
      if (hit.expires <= now()) { items.delete(key); return undefined }
      return hit.value
    },
    set(key, value) {
      items.delete(key)
      items.set(key, { value, expires: now() + ttlMs })
      while (items.size > max) items.delete(items.keys().next().value)
    },
    del(key) { items.delete(key) },
    flushAll() { items.clear() },
    get size() { return items.size }
  }
}

/** Remembers recent messages so they can be sent again when a phone asks for a resend. */
function createMessageStore({ max = 3000 } = {}) {
  const items = new Map()
  const id = (key) => (key?.id ? `${key.remoteJid || ''}|${key.id}` : '')
  return {
    remember(message) {
      const k = id(message?.key)
      if (!k || !message?.message) return
      items.delete(k)
      items.set(k, message.message)
      while (items.size > max) items.delete(items.keys().next().value)
    },
    get(key) {
      const exact = items.get(id(key))
      if (exact) return exact
      // A resend request can name the chat differently (hidden id vs phone number).
      if (!key?.id) return undefined
      for (const [k, value] of items) if (k.endsWith(`|${key.id}`)) return value
      return undefined
    },
    get size() { return items.size }
  }
}

/** allow(key) is true at most once per `ms` for each key. */
function createThrottle(ms, { max = 2000, now = Date.now } = {}) {
  const last = new Map()
  return {
    allow(key) {
      const t = now()
      if (t - (last.get(key) ?? -Infinity) < ms) return false
      last.delete(key)
      last.set(key, t)
      while (last.size > max) last.delete(last.keys().next().value)
      return true
    }
  }
}

/**
 * Rejects if `promise` has not settled within `ms`, so one hung WhatsApp lookup
 * can never hold a chat (or the whole bot) hostage. The underlying request is
 * left to finish in the background; callers decide what to do on timeout.
 */
function withTimeout(promise, ms, label = 'Operation') {
  let timer
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms); timer.unref?.() })
  ])
}

/**
 * Group details looked up once and reused until they change or expire, with
 * simultaneous lookups for the same group sharing a single request. A lookup
 * that hangs times out for the caller instead of blocking the chat forever;
 * if it eventually answers, the result is still cached for next time.
 */
function createGroupCache({ ttlMs = 5 * 60000, max = 500, now = Date.now, timeoutMs = 4000 } = {}) {
  const cache = createTtlCache({ ttlMs, max, now })
  const pending = new Map()
  return {
    peek: (jid) => cache.get(jid),
    invalidate(jid) { cache.del(jid); pending.delete(jid) },
    clear() { cache.flushAll(); pending.clear() },
    async get(jid, fetch) {
      const hit = cache.get(jid)
      if (hit) return hit
      if (pending.has(jid)) return pending.get(jid)
      const request = Promise.resolve().then(() => fetch(jid)).then((meta) => {
        if (meta) cache.set(jid, meta)
        return meta
      }).finally(() => { if (pending.get(jid) === request) pending.delete(jid) })
      pending.set(jid, request)
      return timeoutMs > 0 ? withTimeout(request, timeoutMs, 'Group lookup') : request
    }
  }
}

/**
 * Runs tasks for the same chat one after another and different chats side by side.
 * A task that is still running after `timeoutMs` no longer blocks its chat.
 */
function createChatQueue({ timeoutMs = 90000, onTimeout = () => {}, onError = () => {}, maxPendingPerChat = 20, onDrop = () => {} } = {}) {
  const tails = new Map()
  const pending = new Map()
  return {
    get size() { return tails.size },
    run(key, task) {
      // A chat whose commands all hang must not grow an unbounded backlog:
      // past the cap, new work is dropped instead of queued forever.
      const count = pending.get(key) || 0
      if (maxPendingPerChat > 0 && count >= maxPendingPerChat) { onDrop(key); return Promise.resolve() }
      pending.set(key, count + 1)
      const previous = tails.get(key) || Promise.resolve()
      const next = previous.then(() => new Promise((resolve) => {
        const timer = setTimeout(() => { onTimeout(key); resolve() }, timeoutMs)
        timer.unref?.()
        Promise.resolve().then(task).catch(onError).finally(() => { clearTimeout(timer); resolve() })
      }))
      tails.set(key, next)
      next.then(() => {
        if (tails.get(key) === next) tails.delete(key)
        const left = (pending.get(key) || 1) - 1
        if (left <= 0) pending.delete(key); else pending.set(key, left)
      })
      return next
    }
  }
}

/** True when WhatsApp answered that this number is sending too much. */
function isRateLimitError(error) {
  const code = error?.output?.statusCode || error?.data || error?.statusCode
  return Number(code) === 429 || /rate-overlimit|too many requests|\b429\b/i.test(String(error?.message || error || ''))
}

/** True for an incoming message the saved login could not decrypt. */
function isDecryptFailure(message) {
  return !message?.message && Number(message?.messageStubType) === 2
}

module.exports = { createTtlCache, createMessageStore, createThrottle, createGroupCache, createChatQueue, isRateLimitError, isDecryptFailure, withTimeout }
