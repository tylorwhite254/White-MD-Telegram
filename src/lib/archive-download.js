'use strict'

const fs = require('node:fs')
const { Readable } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { json, request } = require('./http')

const BASE = 'https://archive.org'
const USER_AGENT = 'White-MD (archive movie downloader)'

function cleanTitle(title) {
  return String(title || '').replace(/["\\]/g, ' ').trim()
}

async function search(title, rows = 10) {
  const query = cleanTitle(title)
  if (!query) return []
  const params = new URLSearchParams({
    q: `title:("${query}") AND mediatype:movies`,
    rows: String(Math.max(1, Math.min(Number(rows) || 10, 50))),
    output: 'json',
    'sort[]': 'downloads desc'
  })
  for (const field of ['identifier', 'title', 'year', 'licenseurl']) params.append('fl[]', field)
  const data = await json(`${BASE}/advancedsearch.php?${params}`, {
    headers: { 'user-agent': USER_AGENT }
  }, { label: 'Archive movie search', resource: 'archive.org', retries: 1, timeoutMs: 12000 })
  return data?.response?.docs || []
}

async function listFiles(identifier) {
  const data = await json(`${BASE}/metadata/${encodeURIComponent(identifier)}`, {
    headers: { 'user-agent': USER_AGENT }
  }, { label: 'Archive movie metadata', resource: 'archive.org', retries: 0, timeoutMs: 10000 })
  return data?.files || []
}

function bestMp4(files) {
  return (files || [])
    .filter((file) => /\.mp4$/i.test(file?.name || ''))
    .sort((a, b) => (
      Number(b.height || 0) - Number(a.height || 0) ||
      Number(b.width || 0) - Number(a.width || 0) ||
      Number(b.size || 0) - Number(a.size || 0)
    ))[0] || null
}

function downloadUrl(identifier, filename) {
  return `${BASE}/download/${encodeURIComponent(identifier)}/${encodeURIComponent(filename)}`
}

function normalizedTitle(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function titleRank(title, query) {
  const candidate = normalizedTitle(title)
  const wanted = normalizedTitle(query)
  if (candidate === wanted) return 0
  if (candidate.startsWith(`${wanted} `)) return 1
  if (candidate.includes(wanted)) return 2
  return 3
}

async function findMovie(title, { rows = 10 } = {}) {
  const docs = await search(title, rows)
  // Metadata lookups run together instead of making the user wait for each item in turn.
  const candidates = await Promise.all(docs.map(async (doc, index) => {
    if (!doc?.identifier) return null
    try {
      const file = bestMp4(await listFiles(doc.identifier))
      if (!file) return null
      return {
        identifier: doc.identifier,
        title: doc.title || doc.identifier,
        year: doc.year,
        licenseUrl: doc.licenseurl,
        fileName: file.name,
        size: Number(file.size) || 0,
        width: Number(file.width) || 0,
        height: Number(file.height) || 0,
        mimetype: 'video/mp4',
        itemUrl: `${BASE}/details/${encodeURIComponent(doc.identifier)}`,
        url: downloadUrl(doc.identifier, file.name),
        index
      }
    } catch {
      return null
    }
  }))
  candidates.sort((a, b) => {
    if (!a) return 1
    if (!b) return -1
    return titleRank(a.title, title) - titleRank(b.title, title) || a.index - b.index
  })
  const best = candidates.find(Boolean)
  if (best) delete best.index
  return best || null
}

async function download(identifier, filename, dest) {
  const response = await request(downloadUrl(identifier, filename), {
    headers: { 'user-agent': USER_AGENT }
  }, { label: 'Archive movie download', resource: 'archive.org', retries: 1, timeoutMs: 120000 })
  if (!response.ok || !response.body) throw new Error(`Archive movie download failed: HTTP ${response.status}`)
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(dest))
  return dest
}

module.exports = { search, listFiles, bestMp4, download, downloadUrl, findMovie }
