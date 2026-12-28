'use strict'
const fs = require('node:fs')
const path = require('node:path')
function readLocalIndex(file, fallback) {
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!saved || saved.version !== 1 || !saved.sessions || !saved.users || !saved.settings || !Array.isArray(saved.admins) || !Array.isArray(saved.restrictedPhones)) return fallback
    return { ...fallback, ...saved, settings: { ...fallback.settings, ...saved.settings } }
  } catch { return fallback }
}
function writeLocalIndex(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file + '.tmp', JSON.stringify(data), { mode: 0o600 })
  fs.chmodSync(file + '.tmp', 0o600)
  fs.renameSync(file + '.tmp', file)
}
module.exports = { readLocalIndex, writeLocalIndex }
