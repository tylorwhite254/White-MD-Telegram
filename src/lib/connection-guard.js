'use strict'

// Guards against the duplicate-socket race: connectToWhatsApp() is async
// (auth load + version fetch), and the watchdog, close handler, session
// recovery and web reset can all call it around the same moment. Two live
// sockets on one login knock each other off (440 conflict) and messages can
// land on the socket that lost, so the bot looks linked but never answers.

/** Runs `fn` at most once at a time; concurrent callers share the promise. */
function createSingleFlight(fn) {
  let inFlight = null
  return function singleFlight(...args) {
    if (inFlight) return inFlight
    inFlight = Promise.resolve().then(() => fn(...args)).finally(() => { inFlight = null })
    return inFlight
  }
}

/** Fully retire a replaced socket: no listeners, no timers, no ws. */
function disposeSocket(sock) {
  if (!sock) return
  try { sock.ev?.removeAllListeners?.() } catch {}
  try { sock.ws?.close?.() } catch {}
  try { sock.end?.(undefined) } catch {}
}

module.exports = { createSingleFlight, disposeSocket }
