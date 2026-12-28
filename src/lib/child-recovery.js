'use strict'
// One retry for error/exit, cancelled when the session is stopped or replaced.
function watchChild(child, { active, restart, delay, onFailure = () => {}, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let handled = false
  let timer = null
  let cancelled = false
  const failed = (reason) => {
    if (handled || !active()) return
    handled = true
    onFailure(reason)
    timer = setTimer(() => { timer = null; if (!cancelled && active()) restart() }, delay())
  }
  child.on('error', failed)
  child.on('exit', (code, signal) => failed(signal || code))
  return () => { cancelled = true; handled = true; if (timer !== null) clearTimer(timer); timer = null }
}
module.exports = { watchChild }
