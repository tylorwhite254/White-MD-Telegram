'use strict'

// .clone <url> — downloads a website's page plus its CSS, JS and images and sends them as a ZIP.
const archiver = require('archiver')
const { PassThrough } = require('node:stream')

const MAX_FILES = 80
const MAX_BYTES = 40 * 1024 * 1024

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (WhiteMD Beta site cloner)' }, redirect: 'follow', signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`${res.status} for ${url}`)
  return Buffer.from(await res.arrayBuffer())
}

function assetPath(u) {
  const clean = (u.hostname + u.pathname).replace(/[^a-z0-9._/-]/gi, '_').replace(/\/$/, '/index')
  return `assets/${clean}`.slice(0, 180)
}

module.exports = {
  command: ['clone', 'sitecopy', 'webclone'],
  category: 'tools',
  description: 'clone a website (HTML, CSS, JS, images) into a ZIP',

  async execute({ socket, message, jid, args, prefix }) {
    const reply = (text) => socket.sendMessage(jid, { text }, { quoted: message })
    let input = (args[0] || '').trim()
    if (!input) return reply(`Usage: ${prefix}clone https://example.com`)
    if (!/^https?:\/\//i.test(input)) input = `https://${input}`
    let base
    try { base = new URL(input) } catch { return reply('That is not a valid link.') }
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(base.hostname)) return reply('Private addresses cannot be cloned.')

    try {
      let html = (await get(base.href)).toString('utf8')
      const found = new Map()
      const re = /(?:src|href)=["']([^"'#]+)["']|url\(\s*["']?([^"')]+)["']?\s*\)/gi
      for (const m of html.matchAll(re)) {
        const raw = m[1] || m[2]
        if (!raw || /^(data:|mailto:|tel:|javascript:)/i.test(raw)) continue
        let u
        try { u = new URL(raw, base) } catch { continue }
        if (!/\.(css|js|mjs|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf|avif)(\?|$)/i.test(u.pathname + u.search) && !/stylesheet|icon/i.test(m[0])) continue
        if (found.size < MAX_FILES) found.set(raw, u)
      }
      const zip = archiver('zip', { zlib: { level: 9 } })
      const out = new PassThrough()
      const chunks = []
      out.on('data', (c) => chunks.push(c))
      const ended = new Promise((r) => out.on('end', r))
      zip.pipe(out)
      let total = 0
      let saved = 0
      for (const [raw, u] of found) {
        try {
          const data = await get(u.href)
          total += data.length
          if (total > MAX_BYTES) break
          const local = assetPath(u)
          zip.append(data, { name: local })
          html = html.split(`"${raw}"`).join(`"${local}"`).split(`'${raw}'`).join(`'${local}'`)
          saved += 1
        } catch {}
      }
      zip.append(html, { name: 'index.html' })
      await zip.finalize()
      await ended
      const name = `${base.hostname.replace(/[^a-z0-9.-]/gi, '_')}-clone.zip`
      await socket.sendMessage(jid, {
        document: Buffer.concat(chunks), fileName: name, mimetype: 'application/zip',
        caption: `🌐 *Site cloned*\n${base.href}\n📄 index.html + ${saved} files`
      }, { quoted: message })
    } catch (error) {
      return reply(`Could not clone that site: ${error?.message || 'it did not respond.'}`)
    }
  }
}
