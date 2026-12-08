'use strict'

const { searchFree1080pMovies } = require('../lib/movies')

const configuredMaxBytes = Number(process.env.MAX_FREE_MOVIE_BYTES)
const MAX_MOVIE_BYTES = Number.isFinite(configuredMaxBytes) && configuredMaxBytes > 0
  ? configuredMaxBytes
  : 700 * 1024 * 1024

function safeName(value) {
  return String(value || 'film').replace(/[^a-z0-9._ -]/gi, '').trim().replace(/\s+/g, '_').slice(0, 80) || 'film'
}

function mb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

module.exports = {
  command: 'downloadmovie',
  aliases: ['downloadfilm'],
  category: 'downloads',
  description: 'download a free, reusable 1080p feature film',

  async execute({ socket, message, jid, args, prefix = '.', logger }) {
    const query = (args || []).join(' ').trim()
    if (!query) {
      await socket.sendMessage(jid, {
        text: `Search for a public-domain or freely licensed 1080p film:\n${prefix}downloadmovie <film title>`
      }, { quoted: message })
      return
    }

    try {
      await socket.sendMessage(jid, { text: `Searching for a reusable 1080p copy of *${query}*...` }, { quoted: message })
      const [film] = await searchFree1080pMovies(query, { limit: 1 })
      if (!film) {
        await socket.sendMessage(jid, {
          text: `No public-domain, CC0, CC BY, or CC BY-SA 1080p video was found for "${query}".`
        }, { quoted: message })
        return
      }

      const attribution = `${film.title}${film.year ? ` (${film.year})` : ''}\nSource: ${film.itemUrl}\nLicense: ${film.licenseLabel || film.licenseUrl || 'Public domain'}`
      const fileName = safeName(film.fileName || `${film.title}-1080p.mp4`)
      if (film.size > MAX_MOVIE_BYTES) {
        await socket.sendMessage(jid, {
          text: `${attribution}\n\nThe 1080p file is ${mb(film.size)}, above the ${mb(MAX_MOVIE_BYTES)} send limit. Download it directly:\n${film.url}`
        }, { quoted: message })
        return
      }

      await socket.sendMessage(jid, {
        document: { url: film.url },
        mimetype: film.mimetype || 'video/mp4',
        fileName,
        caption: `${attribution}\nResolution: ${film.width}×${film.height} · ${mb(film.size)}`
      }, { quoted: message })
    } catch (error) {
      logger?.error?.({ err: error }, 'Download movie command failed')
      await socket.sendMessage(jid, {
        text: `Could not download a free 1080p film: ${error?.message || 'the movie providers are unavailable.'}`
      }, { quoted: message })
    }
  }
}
