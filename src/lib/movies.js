'use strict'

/**
 * Movie providers. To add another source, write a function that returns normalised results
 * and expose it from a plugin the same way src/plugins/moviedl.js and archive.js do.
 *
 *   YTS      (movies-api.accel.li)  -> torrent / magnet links with quality and seeds
 *   Archive  (archive.org)          -> free public-domain films you can download directly
 */

const { json } = require('./http')

const YTS_BASE = (process.env.MOVIES_API_URL || 'https://movies-api.accel.li/api/v2/').replace(/\/?$/, '/')
const ARCHIVE_SEARCH = 'https://archive.org/advancedsearch.php'
const ARCHIVE_FEATURE_FILMS = 'collection:feature_films AND format:"MPEG4"'
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php'
const TRACKERS = [
  'udp://open.demonii.com:1337/announce',
  'udp://tracker.openbittorrent.com:80',
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://exodus.desync.com:6969/announce'
]

const QUALITIES = ['480p', '720p', '1080p', '1080p.x265', '2160p', '3D']

function magnet(hash, title) {
  const trackers = TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join('')
  return `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}${trackers}`
}

/** Search YTS. quality is optional (480p, 720p, 1080p, 2160p). */
async function searchYts(query, { quality, limit = 5 } = {}) {
  const params = new URLSearchParams({ query_term: query, sort_by: 'seeds', limit: String(limit) })
  if (quality) params.set('quality', quality)
  const data = await json(`${YTS_BASE}list_movies.json?${params}`, { headers: { 'user-agent': 'White-MD' } }, { label: 'Movie search', resource: 'YTS', retries: 1 })
  return (data?.data?.movies || []).map((movie) => ({
    id: movie.id,
    title: movie.title_long || movie.title,
    year: movie.year,
    rating: movie.rating,
    runtime: movie.runtime,
    genres: movie.genres || [],
    summary: movie.summary || '',
    cover: movie.large_cover_image || movie.medium_cover_image,
    page: movie.url,
    torrents: (movie.torrents || []).map((t) => ({
      quality: t.quality,
      type: t.type,
      size: t.size,
      seeds: t.seeds,
      peers: t.peers,
      hash: t.hash,
      url: t.url,
      magnet: magnet(t.hash, movie.title_long || movie.title)
    }))
  }))
}

/** Search archive.org feature films that have an MP4. */
async function searchArchive(query, { limit = 8 } = {}) {
  const clean = String(query).replace(/["\\]/g, ' ').trim()
  const q = `${ARCHIVE_FEATURE_FILMS}${clean ? ` AND title:(${clean})` : ''}`
  const params = new URLSearchParams({ q, rows: String(limit), output: 'json', 'sort[]': 'downloads desc' })
  for (const field of ['identifier', 'title', 'year', 'downloads']) params.append('fl[]', field)
  const data = await json(`${ARCHIVE_SEARCH}?${params}`, { headers: { 'user-agent': 'White-MD' } }, { label: 'Archive search', resource: 'archive.org', retries: 1 })
  return (data?.response?.docs || []).map((doc) => ({
    identifier: doc.identifier,
    title: doc.title,
    year: doc.year,
    downloads: doc.downloads
  }))
}

function archiveLicenseUrl(metadata = {}) {
  const value = metadata.licenseurl
  return String(Array.isArray(value) ? value[0] : value || '').trim()
}

function isReusableArchiveLicense(licenseUrl) {
  try {
    const url = new URL(licenseUrl)
    if (url.hostname !== 'creativecommons.org') return false
    const path = url.pathname.toLowerCase().replace(/\/+$/, '')
    if (/^\/publicdomain\/(mark|zero)\/1\.0$/.test(path)) return true
    return /^\/licenses\/by(-sa)?\/(1\.0|2\.0|2\.5|3\.0|4\.0)$/.test(path)
  } catch {
    return false
  }
}

/** Find an MP4 file for an archive.org item, optionally enforcing rights and resolution. */
async function archiveFile(identifier, { freeOnly = false, minWidth = 0, minHeight = 0 } = {}) {
  const data = await json(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, { headers: { 'user-agent': 'White-MD' } }, { label: 'Archive item', resource: 'archive.org', retries: 1 })
  const licenseUrl = archiveLicenseUrl(data?.metadata)
  if (freeOnly && !isReusableArchiveLicense(licenseUrl)) return null
  const files = (data?.files || [])
    .filter((file) => (
      /\.mp4$/i.test(file.name || '') &&
      Number(file.size) > 0 &&
      (minWidth <= 0 || Number(file.width) >= minWidth) &&
      (minHeight <= 0 || Number(file.height) >= minHeight)
    ))
    // Prefer the original upload, then the biggest derivative.
    .sort((a, b) => (a.source === 'original' ? -1 : 1) - (b.source === 'original' ? -1 : 1) || Number(b.size) - Number(a.size))
  const file = files[0]
  if (!file) return null
  return {
    title: data?.metadata?.title || identifier,
    name: file.name,
    size: Number(file.size),
    width: Number(file.width) || 0,
    height: Number(file.height) || 0,
    licenseUrl,
    itemUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    url: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(file.name)}`
  }
}

/** Search only archive items with an explicitly reusable license and an HD MP4. */
async function searchFree1080pArchive(query, { limit = 5 } = {}) {
  const clean = String(query || '').replace(/["\\]/g, ' ').trim()
  if (!clean) return []
  const params = new URLSearchParams({
    q: `${ARCHIVE_FEATURE_FILMS} AND licenseurl:* AND title:(${clean})`,
    rows: '50',
    output: 'json',
    'sort[]': 'downloads desc'
  })
  for (const field of ['identifier', 'title', 'year', 'licenseurl']) params.append('fl[]', field)
  const data = await json(`${ARCHIVE_SEARCH}?${params}`, { headers: { 'user-agent': 'White-MD' } }, { label: 'Free movie search', resource: 'archive.org', retries: 1 })
  const results = []
  for (const item of data?.response?.docs || []) {
    const licenseUrl = archiveLicenseUrl(item)
    if (!item.identifier || !isReusableArchiveLicense(licenseUrl)) continue
    const file = await archiveFile(item.identifier, { freeOnly: true, minWidth: 1920, minHeight: 1080 })
    if (!file) continue
    results.push({ ...file, year: item.year })
    if (results.length >= limit) break
  }
  return results
}

function commonsLicense(info) {
  const metadata = info?.extmetadata || {}
  const licenseUrl = String(metadata.LicenseUrl?.value || '').trim()
  if (isReusableArchiveLicense(licenseUrl)) {
    return {
      label: String(metadata.LicenseShortName?.value || 'Creative Commons'),
      url: licenseUrl
    }
  }
  const shortName = String(metadata.LicenseShortName?.value || '').replace(/<[^>]*>/g, '').trim()
  if (/^public domain\b/i.test(shortName)) return { label: shortName, url: '' }
  return null
}

/** Search Wikimedia Commons for reusable video files at 1080p or higher. */
async function searchFree1080pCommons(query, { limit = 5 } = {}) {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `${query} filemime:video`,
    gsrnamespace: '6',
    gsrlimit: '50',
    prop: 'imageinfo',
    iiprop: 'url|size|extmetadata',
    format: 'json',
    formatversion: '2'
  })
  const data = await json(`${COMMONS_API}?${params}`, {
    headers: { 'user-agent': 'White-MD (downloadmovie; public-domain media)' }
  }, { label: 'Commons movie search', resource: 'Wikimedia Commons', retries: 1 })

  const results = []
  for (const page of data?.query?.pages || []) {
    const info = page?.imageinfo?.[0]
    const license = commonsLicense(info)
    if (
      !license ||
      !(Number(info?.width) >= 1920) ||
      !(Number(info?.height) >= 1080) ||
      !(Number(info?.size) > 0)
    ) continue
    let mediaUrl
    try {
      mediaUrl = new URL(info.url)
    } catch {
      continue
    }
    if (mediaUrl.hostname !== 'upload.wikimedia.org') continue

    const title = String(page.title || '').replace(/^File:/i, '')
    const extension = title.match(/\.[a-z0-9]{2,5}$/i)?.[0] || ''
    results.push({
      title,
      size: Number(info.size),
      width: Number(info.width),
      height: Number(info.height),
      licenseUrl: license.url,
      licenseLabel: license.label,
      itemUrl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title).replace(/%20/g, '_')}`,
      url: mediaUrl.href,
      fileName: title,
      mimetype: info.mime || 'application/octet-stream',
      source: 'Wikimedia Commons',
      extension
    })
    if (results.length >= limit) break
  }
  return results
}

async function searchFree1080pMovies(query, { limit = 5 } = {}) {
  const archiveResults = await searchFree1080pArchive(query, { limit })
  if (archiveResults.length >= limit) return archiveResults
  const commonsResults = await searchFree1080pCommons(query, { limit: limit - archiveResults.length })
  return [...archiveResults, ...commonsResults]
}

module.exports = {
  searchYts,
  searchArchive,
  searchFree1080pArchive,
  searchFree1080pCommons,
  searchFree1080pMovies,
  archiveFile,
  isReusableArchiveLicense,
  magnet,
  QUALITIES
}
