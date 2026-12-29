'use strict'

// Live GitHub repository details for the .repo command.
// Cached per process (each session child has its own cache) so many
// deployers checking .repo do not burn the unauthenticated GitHub
// rate limit (60 requests/hour/IP). No token is required; an optional
// GITHUB_TOKEN raises the limit when the host provides one.

const DEFAULT_OWNER = 'tylorwhite254'
const DEFAULT_NAME = 'White-MD-Telegram'
const DEFAULT_CACHE_MS = 10 * 60 * 1000

function parseRepoUrl(value) {
  if (!value) return null
  try {
    const url = new URL(String(value).trim())
    if (!/(^|\.)github\.com$/i.test(url.hostname)) return null
    const parts = url.pathname.split('/').filter(Boolean)
    if (parts.length < 2) return null
    return { owner: parts[0], name: parts[1].replace(/\.git$/i, '') }
  } catch {
    return null
  }
}

function resolveRepo(env = process.env) {
  const fromUrl = parseRepoUrl(env.REPO_URL)
  const owner = String(env.REPO_OWNER || fromUrl?.owner || DEFAULT_OWNER).trim()
  const name = String(env.REPO_NAME || fromUrl?.name || DEFAULT_NAME).trim()
  return { owner, name, url: `https://github.com/${owner}/${name}` }
}

function formatNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number.toLocaleString('en-US') : '0'
}

function formatSize(kilobytes) {
  const kb = Number(kilobytes)
  if (!Number.isFinite(kb) || kb <= 0) return 'Unknown'
  if (kb < 1024) return `${formatNumber(kb)} KB`
  return `${(kb / 1024).toFixed(kb >= 10240 ? 1 : 2)} MB`
}

function formatDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Unknown'
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi'
  }).format(date)
}

function formatRepo(repo, { stale = false } = {}) {
  const fullName = repo.full_name || `${repo.owner?.login || DEFAULT_OWNER}/${repo.name || DEFAULT_NAME}`
  const lines = [
    `*📦 ${fullName}*`,
    ''
  ]
  if (repo.description) lines.push(`_${String(repo.description).trim()}_`, '')
  lines.push(
    `🍴 *Forks:* ${formatNumber(repo.forks_count)}`,
    `⭐ *Stars:* ${formatNumber(repo.stargazers_count)}`,
    `👀 *Watchers:* ${formatNumber(repo.subscribers_count ?? repo.watchers_count)}`,
    `🐛 *Open issues:* ${formatNumber(repo.open_issues_count)}`,
    '',
    `👤 *Owner:* ${repo.owner?.login || 'Unknown'}`,
    `💻 *Language:* ${repo.language || 'Unknown'}`,
    `📏 *Size:* ${formatSize(repo.size)}`,
    `🌿 *Default branch:* ${repo.default_branch || 'main'}`,
    `🔓 *Visibility:* ${repo.private ? 'Private' : 'Public'}`,
    `📜 *License:* ${repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION' ? repo.license.spdx_id : (repo.license?.name || 'None')}`,
    `🗓️ *Created:* ${formatDate(repo.created_at)}`,
    `🔄 *Last updated:* ${formatDate(repo.updated_at)}`,
    `🚀 *Last push:* ${formatDate(repo.pushed_at)}`
  )
  if (Array.isArray(repo.topics) && repo.topics.length) {
    lines.push(`🏷️ *Topics:* ${repo.topics.join(', ')}`)
  }
  if (repo.homepage) lines.push(`🌐 *Homepage:* ${repo.homepage}`)
  lines.push(
    '',
    `🔗 ${repo.html_url || resolveRepo().url}`
  )
  if (stale) lines.push('', '_⚠️ Live stats are temporarily unavailable — showing the last cached details._')
  lines.push('', '*© Tylor White*')
  return lines.join('\n')
}

function fallbackText(target, error) {
  const reason = error?.status === 403 || error?.status === 429
    ? 'GitHub API rate limit reached, try again in a few minutes.'
    : 'Live GitHub stats are unavailable right now.'
  return [
    `*📦 ${target.owner}/${target.name}*`,
    '',
    `⚠️ ${reason}`,
    '',
    `🔗 ${target.url}`,
    '',
    '*© Tylor White*'
  ].join('\n')
}

function createRepoService(options = {}) {
  const env = options.env || process.env
  const fetchImpl = options.fetchImpl || globalThis.fetch
  const now = options.now || Date.now
  const cacheMs = Number(options.cacheMs ?? env.REPO_CACHE_MS ?? DEFAULT_CACHE_MS)
  const cache = new Map() // key -> { repo, fetchedAt }
  const inflight = new Map() // key -> Promise

  async function fetchRepo(target) {
    const headers = {
      accept: 'application/vnd.github+json',
      'user-agent': 'White-MD',
      'x-github-api-version': '2022-11-28'
    }
    if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`
    const response = await fetchImpl(
      `https://api.github.com/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.name)}`,
      { headers, signal: AbortSignal.timeout(10000) }
    )
    if (!response.ok) {
      const error = new Error(`GitHub API returned HTTP ${response.status}`)
      error.status = response.status
      throw error
    }
    return response.json()
  }

  // Returns { repo, stale } or throws when nothing (not even stale) is known.
  async function getRepo(target = resolveRepo(env)) {
    const key = `${target.owner}/${target.name}`.toLowerCase()
    const cached = cache.get(key)
    if (cached && now() - cached.fetchedAt < cacheMs) {
      return { repo: cached.repo, stale: false }
    }
    if (!inflight.has(key)) {
      inflight.set(key, fetchRepo(target)
        .then((repo) => {
          cache.set(key, { repo, fetchedAt: now() })
          return repo
        })
        .finally(() => inflight.delete(key)))
    }
    try {
      const repo = await inflight.get(key)
      return { repo, stale: false }
    } catch (error) {
      if (cached) return { repo: cached.repo, stale: true }
      throw error
    }
  }

  return { getRepo, cache }
}

const defaultService = createRepoService()

module.exports = {
  DEFAULT_OWNER,
  DEFAULT_NAME,
  parseRepoUrl,
  resolveRepo,
  formatRepo,
  fallbackText,
  createRepoService,
  getRepo: (target) => defaultService.getRepo(target)
}
