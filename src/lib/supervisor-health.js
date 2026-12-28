'use strict'
// The supervisor is a separate process: its timers still run if the bot freezes.
function watchHeartbeat(child, { active = () => true, now = Date.now, timeoutMs = 90000, graceMs = 180000, killAfterMs = 8000, setEvery = setInterval, clearEvery = clearInterval, setTimer = setTimeout, clearTimer = clearTimeout, log = console.warn } = {}) {
  const started = now()
  let lastBeat = started, stopping = false, closed = false, forceTimer = null
  const alive = () => child.exitCode === null && child.signalCode === null
  const beat = (message) => { if (message?.type === 'white-md-heartbeat') lastBeat = now() }
  child.on('message', beat)
  const interval = setEvery(() => {
    if (closed || stopping || !active() || !alive() || now() - started < graceMs || now() - lastBeat < timeoutMs) return
    stopping = true
    log('[WHITEMD BETA] Bot heartbeat stopped; restarting with saved sessions.')
    try { child.kill('SIGTERM') } catch {}
    forceTimer = setTimer(() => {
      if (!closed && active() && alive()) { try { child.kill('SIGKILL') } catch {} }
    }, killAfterMs)
    forceTimer.unref?.()
  }, 10000)
  interval.unref?.()
  const cancel = () => {
    closed = true
    clearEvery(interval)
    if (forceTimer !== null) clearTimer(forceTimer)
    child.removeListener('message', beat)
    child.removeListener('exit', cancel)
    child.removeListener('error', cancel)
  }
  child.once('exit', cancel)
  child.once('error', cancel)
  return cancel
}
module.exports = { watchHeartbeat }
