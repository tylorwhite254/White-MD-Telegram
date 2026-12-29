'use strict'

// Crash-safe replacement for Baileys' useMultiFileAuthState.
// Baileys writes creds.json in place, so a crash or restart mid-write leaves an empty/corrupt
// file and the bot asks for a new QR. Here every write goes to a temp file, is fsynced and then
// renamed (atomic), and creds.json keeps a .bak copy that is used if the main file is unreadable.
const fs = require('node:fs')
const path = require('node:path')
const { BufferJSON, initAuthCreds, proto } = require('@whiskeysockets/baileys')

const fixName = (name) => String(name).replace(/\//g, '__').replace(/:/g, '-')

function writeAtomic(file, text, { fsync = true } = {}) {
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`
  const fd = fs.openSync(tmp, 'w')
  try { fs.writeSync(fd, text); if (fsync) fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
  fs.renameSync(tmp, file)
}

function readJson(file) {
  try {
    const text = fs.readFileSync(file, 'utf8')
    if (!text.trim()) return null
    return JSON.parse(text, BufferJSON.reviver)
  } catch { return null }
}

function cleanupTemps(dir) {
  try { for (const f of fs.readdirSync(dir)) if (f.endsWith('.tmp')) fs.rmSync(path.join(dir, f), { force: true }) } catch {}
}

async function useSafeMultiFileAuthState(folder) {
  fs.mkdirSync(folder, { recursive: true })
  cleanupTemps(folder)
  const credsFile = path.join(folder, 'creds.json')
  const credsBak = path.join(folder, 'creds.json.bak')

  // Signal keys are read/written constantly while messages flow. Reading them
  // from disk and fsyncing every write blocks the event loop, so reads are
  // cached in memory and only creds.json (the login itself) is fsynced.
  // Key files are still written atomically (temp file + rename).
  const keyCache = new Map()
  const writeData = (data, name) => {
    const file = path.join(folder, fixName(name))
    const text = JSON.stringify(data, BufferJSON.replacer)
    const isCreds = name === 'creds.json'
    writeAtomic(file, text, { fsync: isCreds })
    if (isCreds) writeAtomic(credsBak, text)
    else keyCache.set(name, data)
  }
  const readData = (name) => {
    if (keyCache.has(name)) return keyCache.get(name)
    const value = readJson(path.join(folder, fixName(name)))
    // Never cache a miss: a key written later (retry receipt, another socket
    // instance finishing an in-flight write) must be seen, or every message
    // needing that key fails to decrypt until the cache evicts it.
    if (value == null) return value
    keyCache.set(name, value)
    while (keyCache.size > 5000) keyCache.delete(keyCache.keys().next().value)
    return value
  }
  const removeData = (name) => {
    keyCache.delete(name)
    try { fs.rmSync(path.join(folder, fixName(name)), { force: true }) } catch {}
  }

  let creds = readJson(credsFile)
  if (!creds) {
    creds = readJson(credsBak)
    if (creds) writeAtomic(credsFile, JSON.stringify(creds, BufferJSON.replacer)) // repaired from backup
  }
  if (!creds) creds = initAuthCreds()

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {}
          for (const id of ids) {
            let value = readData(`${type}-${id}.json`)
            if (type === 'app-state-sync-key' && value) value = proto.Message.AppStateSyncKeyData.fromObject(value)
            data[id] = value
          }
          return data
        },
        set: async (data) => {
          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category])) {
              const value = data[category][id]
              const name = `${category}-${id}.json`
              if (value) writeData(value, name)
              else removeData(name)
            }
          }
        }
      }
    },
    saveCreds: async () => writeData(creds, 'creds.json')
  }
}

module.exports = { useSafeMultiFileAuthState, writeAtomic }
