'use strict'

// Baileys/Sharp throw "Input file contains unsupported image format" when a
// remote menu/startup image URL returns HTML, AVIF, or anything that is not a
// real JPEG/PNG/WebP/GIF. Validate magic bytes before handing bytes to Baileys
// so callers can fall back to the bundled picture or plain text instead.
function isSupportedImageBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false
  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true
  // PNG
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return true
  // GIF
  const head = buffer.subarray(0, 6).toString('ascii')
  if (head === 'GIF87a' || head === 'GIF89a') return true
  // WebP: RIFF....WEBP
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return true
  return false
}

async function fetchValidatedImage(url, { timeoutMs = 4000, fetchImpl = fetch } = {}) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error(`Image fetch failed: HTTP ${response.status}`)
  const buffer = Buffer.from(await response.arrayBuffer())
  if (!isSupportedImageBuffer(buffer)) throw new Error('Unsupported image format')
  return buffer
}

module.exports = { isSupportedImageBuffer, fetchValidatedImage }
