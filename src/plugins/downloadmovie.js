'use strict'

const { findMovie } = require('../lib/archive-download')

const configuredMaxBytes = Number(process.env.MAX_FREE_MOVIE_BYTES)
const MAX_MOVIE_BYTES = Number.isFinite(configuredMaxBytes) && configuredMaxBytes > 0
  ? configuredMaxBytes
  : 700 * 1024 * 1024

function safeName(value) {
  return String(value || 'film').replace(/[^a-z0-9._ -]/gi, '').trim().replace(/\s+/g, '_').slice(0, 80) || 'film'
}

function mb(bytes) {
  return bytes > 0 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : 'size unavailable'
}

module.exports = {
  command: 'downloadmovie',
  aliases: ['downloadfilm'],
  category: 'downloads',
  description: 'search Archive.org and download the best matching MP4',

  async execute({ socket, message, jid, args, prefix = '.', logger }) {
    const query = (args || []).join(' ').trim()
    if (!query) {
      await socket.sendMessage(jid, {
        text: `Search Archive.org and download the best available MP4:\n${prefix}downloadmovie <movie title>`
      }, { quoted: message })
      return
    }

    try {
      await socket.sendMessage(jid, { text: `Searching Archive.org for *${query}*...` }, { quoted: message })
      const film = await findMovie(query)
      if (!film) {
        await socket.sendMessage(jid, {
          text: `No downloadable MP4 was found for "${query}". Try the full movie title or another spelling.`
        }, { quoted: message })
        return
      }

      const title = `${film.title}${film.year ? ` (${film.year})` : ''}`
      const resolution = film.height ? `${film.width || '?'}×${film.height}` : 'MP4'
      const attribution = `*${title}*\nSource: ${film.itemUrl}\nResolution: ${resolution} · ${mb(film.size)}`
      const fileName = safeName(film.fileName || `${film.title}.mp4`)
      if (film.size > MAX_MOVIE_BYTES) {
        await socket.sendMessage(jid, {
          text: `${attribution}\n\nThe file is above the ${mb(MAX_MOVIE_BYTES)} send limit. Download it directly:\n${film.url}`
        }, { quoted: message })
        return
      }

      await socket.sendMessage(jid, { text: `Sending *${title}*. Large movies can take a while to upload...` }, { quoted: message })
      await socket.sendMessage(jid, {
        document: { url: film.url },
        mimetype: film.mimetype,
        fileName,
        caption: attribution
      }, { quoted: message })
    } catch (error) {
      logger?.error?.({ err: error }, 'Download movie command failed')
      await socket.sendMessage(jid, {
        text: `Could not download that movie: ${error?.message || 'Archive.org is unavailable.'}`
      }, { quoted: message })
    }
  }
}
