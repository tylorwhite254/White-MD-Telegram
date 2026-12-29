'use strict'

// Rules that keep the bot online for weeks without anyone watching it.

const MAX_RECONNECT_DELAY_MS = 30000

/**
 * How long to wait before reconnect number `attempt` (0 = first try after a drop).
 * The wait doubles each time up to one minute, so an outage is retried forever
 * without hammering WhatsApp, which can get a number temporarily blocked.
 */
function reconnectDelay(attempt = 0, { conflict = false, restartRequired = false } = {}) {
  // WhatsApp asks for an immediate restart right after a pairing code is accepted.
  if (restartRequired) return 500
  if (conflict) return Math.min(8000 * 2 ** Math.max(0, Math.min(Number(attempt) || 0, 3)), MAX_RECONNECT_DELAY_MS)
  // First drops come back almost immediately; only a long outage slows down.
  const n = Math.max(0, Number(attempt) || 0)
  if (n < 3) return 500
  return Math.min(2000 * 2 ** Math.min(n - 3, 5), MAX_RECONNECT_DELAY_MS)
}

/**
 * What the watchdog does with a linked bot that has been offline for `offlineMs`.
 * A bot that is still waiting to be paired is never touched.
 */
function watchdogAction({ linked, online, offlineMs, sinceLastForceMs, forceAfterMs = 2 * 60000, exitAfterMs = 10 * 60000 }) {
  if (!linked || online) return 'ok'
  if (offlineMs >= exitAfterMs) return 'restart-process'
  if (offlineMs >= forceAfterMs && sinceLastForceMs >= forceAfterMs) return 'force-reconnect'
  return 'ok'
}

const CONFLICT_PAUSE_MS = 5 * 60000

/**
 * How long to wait after WhatsApp closed the connection because the same login is
 * open somewhere else. Reconnecting straight away only knocks the other copy off,
 * which then knocks this one off again, so after a few tries the wait gets long.
 */
function conflictDelay(count = 1) {
  const n = Math.max(1, Number(count) || 1)
  if (n >= 4) return CONFLICT_PAUSE_MS
  return Math.min(8000 * 2 ** (n - 1), MAX_RECONNECT_DELAY_MS)
}

/**
 * A linked, "ready" bot that has heard nothing from WhatsApp for a while may be
 * on a half-dead socket: WhatsApp never reports a close, so no reconnect ever
 * happens and the bot looks switched off while the process is fine. After
 * `silenceAfterMs` of silence the watchdog probes the socket; two failed
 * probes in a row force a fresh connection.
 */
function silentDeathAction({ linked, online, silenceMs, probeFailures = 0, silenceAfterMs = 5 * 60000, inboundSilenceMs = silenceMs, inboundReconnectAfterMs = 60 * 60000, messageSilenceMs = null, messageReconnectAfterMs = 0 }) {
  if (!linked || !online) return 'ok'
  if (probeFailures >= 2) return 'force-reconnect'
  // A socket can keep answering IQ pings while WhatsApp has stopped delivering
  // messages to it. Probe success must never mask that: if nothing at all has
  // arrived for a long window, reconnect anyway (login is kept). 0 disables.
  if (inboundReconnectAfterMs > 0 && inboundSilenceMs >= inboundReconnectAfterMs) return 'reconnect-inbound-silence'
  // Presence/receipt events can keep arriving on a socket WhatsApp no longer
  // delivers messages to, resetting the event-silence clock forever while the
  // bot ignores every command. The message clock is separate: no real
  // incoming message for a long window forces a fresh connection too.
  if (messageReconnectAfterMs > 0 && messageSilenceMs !== null && messageSilenceMs >= messageReconnectAfterMs) return 'reconnect-message-silence'
  if (silenceMs >= silenceAfterMs) return 'probe'
  return 'ok'
}

/**
 * Incoming messages that fail to decrypt arrive as empty stubs: the bot looks
 * online, probes pass, yet every command is unreadable. A run of failures with
 * no successful decrypt in between means the signal session has desynced; a
 * fresh connection usually resyncs it. Cooldown stops reconnect loops when
 * only re-pairing can help.
 */
function decryptFailureAction({ failures = 0, threshold = 8, sinceLastForceMs = Infinity, cooldownMs = 30 * 60000 } = {}) {
  if (failures < threshold) return 'ok'
  if (sinceLastForceMs < cooldownMs) return 'warn'
  return 'force-reconnect'
}

/**
 * Replies failing to send while the socket still claims to be ready is the
 * other silent-death shape. Rate-limit (429) failures are excluded by the
 * caller; a run of other failures forces a fresh connection, with cooldown.
 */
function sendFailureAction({ consecutiveFailures = 0, threshold = 5, sinceLastForceMs = Infinity, cooldownMs = 10 * 60000 } = {}) {
  if (consecutiveFailures < threshold) return 'ok'
  if (sinceLastForceMs < cooldownMs) return 'warn'
  return 'force-reconnect'
}

module.exports = { reconnectDelay, watchdogAction, conflictDelay, silentDeathAction, decryptFailureAction, sendFailureAction, MAX_RECONNECT_DELAY_MS, CONFLICT_PAUSE_MS }
