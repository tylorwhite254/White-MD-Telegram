'use strict'
// Unknown process state must be rebuilt by the supervisor, not left alive and silent.
function installFatalRecovery({ name, processRef = process, log = console.error, expected = () => false }) {
  let exiting = false
  const fail = (kind) => (error) => {
    if (expected(error) || exiting) return
    exiting = true
    try { log(`[${name}] ${kind}; restarting with saved sessions:`, error?.message || String(error)) }
    finally { processRef.exit(1) }
  }
  processRef.on('uncaughtException', fail('uncaught exception'))
  processRef.on('unhandledRejection', fail('unhandled rejection'))
}
module.exports = { installFatalRecovery }
