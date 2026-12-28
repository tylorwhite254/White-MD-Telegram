'use strict'

const { request } = require('./http')

async function fetchImageUrl(url, label, extractUrl, options = {}) {
  const response = await request(url, options, { retries: 1, timeoutMs: 60000, label })
  if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}`)

  let data
  try {
    data = await response.json()
  } catch {
    throw new Error(`${label} returned invalid JSON`)
  }

  const value = extractUrl(data)
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} returned no image URL`)
  }

  let imageUrl
  try {
    imageUrl = new URL(value)
  } catch {
    throw new Error(`${label} returned an invalid image URL`)
  }
  if (imageUrl.protocol !== 'https:' || !imageUrl.hostname) {
    throw new Error(`${label} returned a non-HTTPS image URL`)
  }
  return imageUrl.href
}

function safeErrorMessage(error) {
  return String(error?.message || 'provider unavailable')
    .replace(/([?&](?:api[_-]?key|prompt|q)=)[^&\s]*/gi, '$1[redacted]')
    .slice(0, 240)
}

module.exports = { fetchImageUrl, safeErrorMessage }
