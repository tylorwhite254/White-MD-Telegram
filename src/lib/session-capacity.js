'use strict'
// Multi-session capacity + anti-thundering-herd helpers.
//
// Measured 2026-12-29: one White MD child (Node + Baileys + plugins, unpaired
// and reconnecting) sits at ~200 MB RSS. Connected/idle sessions are similar
// order; busy media commands spike higher. Planning at 130 MB/session (the old
// figure) oversubscribes small containers and the OOM killer then takes out
// random sessions, so the default budget is 200 MB/session plus a reserve for
// the manager, Telegram polling and the OS.
const fs = require('node:fs')
const os = require('node:os')

const MB = 1024 * 1024
const DEFAULT_SESSION_MEMORY_MB = 200
const DEFAULT_RESERVE_MB = 512

/** Container memory limit (Pterodactyl/Docker), or null when unlimited/unknown. */
function cgroupMemoryLimitBytes(readFile = (p) => fs.readFileSync(p, 'utf8')) {
  for (const file of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    try {
      const raw = String(readFile(file)).trim()
      if (!raw || raw === 'max') continue
      const value = Number(raw)
      // cgroup v1 reports a near-2^63 sentinel when unlimited.
      if (Number.isFinite(value) && value > 0 && value < 2 ** 62) return value
    } catch {}
  }
  return null
}

/**
 * How many WhatsApp sessions this host can hold.
 * Explicit MAX_SESSIONS always wins; otherwise derive from the smaller of
 * host RAM and the container limit, minus a reserve. Never below 1, and the
 * old floor of 5 on tiny hosts is gone: promising 5 bots on 512 MB just
 * guarantees OOM kills.
 */
function sessionCapacity({ env = process.env, totalMemBytes = os.totalmem(), cgroupLimitBytes = cgroupMemoryLimitBytes() } = {}) {
  const explicit = Number(env.MAX_SESSIONS)
  const perSessionMb = Number(env.SESSION_MEMORY_MB) > 0 ? Number(env.SESSION_MEMORY_MB) : DEFAULT_SESSION_MEMORY_MB
  const reserveMb = Number(env.SESSION_RESERVE_MB) >= 0 && env.SESSION_RESERVE_MB !== '' && env.SESSION_RESERVE_MB !== undefined
    ? Number(env.SESSION_RESERVE_MB) : DEFAULT_RESERVE_MB
  const limitBytes = cgroupLimitBytes && cgroupLimitBytes < totalMemBytes ? cgroupLimitBytes : totalMemBytes
  const usableMb = Math.max(0, Math.floor(limitBytes / MB) - reserveMb)
  const byMemory = Math.max(1, Math.floor(usableMb / perSessionMb))
  return {
    maxSessions: explicit > 0 ? Math.floor(explicit) : byMemory,
    byMemory,
    perSessionMb,
    reserveMb,
    limitMb: Math.floor(limitBytes / MB),
    containerLimited: Boolean(cgroupLimitBytes && cgroupLimitBytes < totalMemBytes),
    explicit: explicit > 0
  }
}

/** Stable 0..1 fraction from a string (phone), so each session gets its own phase. */
function hashFraction(value) {
  const text = String(value || '')
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) / 2 ** 32
}

/**
 * Deterministic per-session jitter in [0, windowMs). Sessions that all booted
 * together (manager restart) would otherwise hit the 30-minute message-silence
 * watchdog, heartbeat and reconnect timers in the same second forever.
 */
function sessionJitterMs(key, windowMs) {
  const window = Number(windowMs)
  if (!Number.isFinite(window) || window <= 0) return 0
  return Math.floor(hashFraction(key) * window)
}

/** Delay before starting the i-th session in a bulk (re)start. */
function staggerDelayMs(index, intervalMs) {
  const interval = Number(intervalMs)
  if (!Number.isFinite(interval) || interval <= 0) return 0
  return Math.max(0, Math.floor(index)) * interval
}

/**
 * Child-process restart delay with jitter. The old fixed 800 ms for the first
 * five crashes meant a WhatsApp outage restarted every session in lockstep.
 */
function childRestartDelayMs(restarts, key = '', random = Math.random) {
  const n = Math.max(1, Number(restarts) || 1)
  const base = n <= 2 ? 1000 : Math.min(30000, 2000 * 2 ** Math.min(n - 2, 4))
  const jitter = Math.floor((key ? hashFraction(key + ':' + n) : random()) * Math.min(5000, base))
  return base + jitter
}

module.exports = {
  sessionCapacity,
  cgroupMemoryLimitBytes,
  hashFraction,
  sessionJitterMs,
  staggerDelayMs,
  childRestartDelayMs,
  DEFAULT_SESSION_MEMORY_MB,
  DEFAULT_RESERVE_MB
}
