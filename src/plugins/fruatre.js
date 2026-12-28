'use strict'

const { request } = require('../lib/http')

const BASE_URL = 'https://api.fruatre.my.id'
const MAX_REPLY_LENGTH = 3500
const ENDPOINTS = {
  'ai/deepchat': 'POST',
  'ai/google-ai-mode': 'POST',
  'anime/tracemoe': 'POST',
  'manga/shinigami-latest': 'GET',
  'manga/shinigami-top': 'GET',
  'manga/shinigami-recommend': 'GET',
  'manga/shinigami-search': 'GET',
  'manga/shinigami-detail': 'GET',
  'manga/shinigami-chapters': 'GET',
  'manga/shinigami-images': 'GET',
  'novel/perpus-home': 'GET',
  'novel/perpus-list': 'GET',
  'novel/perpus-categories': 'GET',
  'novel/perpus-detail': 'GET',
  'novel/perpus-search': 'GET',
  'novel/perpus-trending': 'GET',
  'film/7movies': 'POST',
  'film/dracinema-collections': 'GET',
  'film/dracinema-detail': 'GET',
  'film/dracinema-popular': 'GET',
  'film/dracinema-search': 'GET',
  'film/dracinema-trending': 'GET',
  'film/dracinema-watch': 'GET',
  'film/dramabox-home': 'GET',
  'film/dramabox-browse': 'GET',
  'film/dramabox-categories': 'GET',
  'film/dramabox-detail': 'GET',
  'film/dramabox-episodes': 'GET',
  'film/dramabox-qualities': 'GET',
  'film/dramabox-search': 'GET',
  'film/dramabox-stream': 'GET',
  'film/flickreels-home': 'GET',
  'film/flickreels-classify': 'GET',
  'film/flickreels-detail': 'GET',
  'film/flickreels-genres': 'GET',
  'film/flickreels-search': 'GET',
  'film/flickreels-trending': 'GET',
  'film/flickreels-watch': 'GET',
  'film/reelshort-home': 'GET',
  'film/reelshort-detail': 'GET',
  'film/reelshort-search': 'GET',
  'film/reelshort-shelf': 'GET',
  'film/reelshort-watch': 'GET',
  'film/stardusttv-home': 'GET',
  'film/stardusttv-detail': 'GET',
  'film/stardusttv-search': 'GET',
  'film/stardusttv-watch': 'GET',
  'downloader/facebook': 'GET',
  'internet/bilibili-search': 'GET',
  'internet/pagespeed': 'POST',
  'internet/tokopedia': 'GET',
  'info/galaprimes': 'POST',
  'info/worldometers-co2': 'GET',
  'info/worldometers-country-codes': 'GET',
  'info/worldometers-covid': 'GET',
  'info/worldometers-gdp': 'GET',
  'info/worldometers-population': 'GET',
  'islami/chathpt': 'GET',
  'maker/textpro': 'POST',
  'tools/google-translate': 'POST',
  'tools/upscaler': 'POST',
  'stalker/bigo': 'POST',
  'stalker/bilibili': 'POST',
  'stalker/brawlstars': 'POST',
  'stalker/clashroyale': 'POST',
  'stalker/coc': 'POST',
  'stalker/endfield': 'POST',
  'stalker/freefire': 'POST',
  'stalker/genshin': 'POST',
  'stalker/hsr': 'POST',
  'stalker/mlbb': 'POST',
  'stalker/pubg': 'POST',
  'stalker/snackvideo': 'POST',
  'stalker/snapchat': 'POST',
  'stalker/substack': 'POST',
  'stalker/threads': 'POST',
  'stalker/wuwa': 'POST',
  'stalker/zzz': 'POST'
}

function endpointKey(input) {
  return String(input || '').trim().replace(/^\/?api\//i, '').replace(/^\/+|\/+$/g, '')
}

function formatResponse(text) {
  if (!text) return '(empty response)'
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

function queryValue(value) {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function buildUrl(route, params) {
  const url = new URL(`/api/${route}`, BASE_URL)
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined && item !== null) url.searchParams.append(key, queryValue(item))
    }
  }
  return url
}

function helpText(prefix) {
  return `Fruatre API (${Object.keys(ENDPOINTS).length} listed endpoints)\n\n` +
    `List routes: ${prefix}fruatre list [category]\n` +
    `Call a route: ${prefix}fruatre <route> [JSON parameters]\n` +
    `Example: ${prefix}fruatre manga/shinigami-search {"query":"one piece"}\n` +
    `POST example: ${prefix}fruatre ai/deepchat {"message":"hello"}\n` +
    'GET parameters are sent as query parameters; POST parameters are sent as a JSON body. ' +
    'The API announcement does not specify parameter names, so use the names required by Fruatre.'
}

module.exports = {
  command: 'fruatre',
  category: 'tools',
  description: 'call the listed Fruatre API endpoints',
  usage: '.fruatre <route> [JSON parameters]',
  noAutoButtons: true,
  ENDPOINTS,

  async execute({ socket, jid, args = [], message, prefix = '.' }) {
    const reply = (text) => socket.sendMessage(jid, { text }, { quoted: message })
    const routeInput = args[0]
    if (!routeInput || ['help', '-h', '--help'].includes(routeInput.toLowerCase())) {
      return reply(helpText(prefix))
    }

    if (routeInput.toLowerCase() === 'list') {
      const category = args[1]?.toLowerCase()
      const routes = Object.entries(ENDPOINTS).filter(([route]) => !category || route.startsWith(`${category}/`))
      if (!routes.length) {
        return reply(category
          ? `Unknown or empty category "${category}". Run ${prefix}fruatre list to see all categories.`
          : 'No Fruatre endpoints are configured.')
      }
      const groups = new Map()
      for (const [route, method] of routes) {
        const [group, name] = route.split('/')
        if (!groups.has(group)) groups.set(group, [])
        groups.get(group).push(`${method} /api/${group}/${name}`)
      }
      const text = [...groups].map(([group, entries]) => `*${group}*\n${entries.join('\n')}`).join('\n\n')
      return reply(text.length > MAX_REPLY_LENGTH ? `${text.slice(0, MAX_REPLY_LENGTH - 20)}\n… list truncated` : text)
    }

    const route = endpointKey(routeInput)
    const method = ENDPOINTS[route]
    if (!method) return reply(`Unknown Fruatre route. Run ${prefix}fruatre list to see available routes.`)

    let params = {}
    const rawParams = args.slice(1).join(' ').trim()
    if (rawParams) {
      try {
        params = JSON.parse(rawParams)
      } catch {
        return reply('Parameters must be a valid JSON object, for example {"query":"one piece"}.')
      }
      if (!params || typeof params !== 'object' || Array.isArray(params)) {
        return reply('Parameters must be a JSON object, for example {"query":"one piece"}.')
      }
    }

    try {
      const url = buildUrl(route, method === 'GET' ? params : {})
      const response = await request(url, {
        method,
        headers: { accept: 'application/json', ...(method === 'POST' ? { 'content-type': 'application/json' } : {}) },
        ...(method === 'POST' ? { body: JSON.stringify(params) } : {})
      }, { retries: 1, timeoutMs: 30000, label: 'Fruatre API' })
      const body = await response.text()
      if (!response.ok) {
        throw new Error(`Fruatre API returned HTTP ${response.status}${body ? `: ${body.slice(0, 250)}` : ''}`)
      }
      const result = formatResponse(body)
      return reply(result.length > MAX_REPLY_LENGTH
        ? `${result.slice(0, MAX_REPLY_LENGTH - 20)}\n… response truncated`
        : result)
    } catch (error) {
      console.error('[fruatre] request failed:', error.message)
      return reply(`Fruatre API request failed: ${error.message}`)
    }
  }
}
