'use strict'
const os = require('node:os')
const MENU_STYLES = { 1: 'buttons', 2: 'list', 3: 'number', 4: 'iphone' }
const MENU_STYLE_NAMES = { buttons: 'Buttons', list: 'List', number: 'Reply with number', iphone: 'iPhone · Photo & categories' }
/**
 * What .menustyle should do. Never 'silent': a non-owner gets an explanation
 * (total silence looked exactly like a broken command), the owner with no or
 * an unknown argument gets the picker, a valid pick sets the style.
 */
function menustyleDecision({ isOwner = false, arg = '' } = {}) {
  if (!isOwner) return { action: 'deny', style: null }
  const style = resolveMenuStyle(arg)
  return style ? { action: 'set', style } : { action: 'picker', style: null }
}
function resolveMenuStyle(value) {
  const key = String(value || '').trim().toLowerCase()
  return Object.hasOwn(MENU_STYLES, key) ? MENU_STYLES[key] : (Object.hasOwn(MENU_STYLE_NAMES, key) ? key : null)
}
function collectMenuStats({ menuConfig, requester, prefix, mode, version, commands, env = process.env, now = new Date(), system = os, uptime = process.uptime() }) {
  let zone = env.TZ || menuConfig.timezone || 'UTC'
  try { new Intl.DateTimeFormat('en-GB', { timeZone: zone }).format(now) } catch { zone = 'UTC' }
  const date = (options) => new Intl.DateTimeFormat('en-GB', { ...options, timeZone: zone }).format(now)
  const total = system.totalmem(), used = Math.max(0, total - system.freemem())
  const seconds = Math.max(0, Math.floor(uptime))
  return {
    Owner: menuConfig.ownerName, Prefix: prefix, User: requester || 'Unknown',
    Plan: menuConfig.plan || 'Not configured', Version: version,
    Time: `${date({ hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })} (${zone})`,
    Uptime: `${Math.floor(seconds / 86400)}d ${Math.floor(seconds % 86400 / 3600)}h ${Math.floor(seconds % 3600 / 60)}m ${seconds % 60}s`,
    Commands: commands, Today: date({ weekday: 'long' }), Date: date({ day: '2-digit', month: '2-digit', year: 'numeric' }),
    Platform: system.platform().toUpperCase(), Runtime: `Node.js ${process.version}`,
    CPU: system.cpus()[0]?.model || 'Unavailable',
    RAM: `${Math.round(used / 1048576)}MB / ${Math.round(total / 1048576)}MB (${total ? (used / total * 100).toFixed(1) : '0.0'}%)`,
    Mode: mode === 'private' ? 'Private' : 'Public', Mood: menuConfig.mood || '🌙'
  }
}
function statsHeader(stats) {
  return Object.entries(stats).map(([label, value]) => `│ *${label}:* ${value}`).join('\n') + '\n╰──────────────'
}
// Reference-style list menu (the forwarded catalog card in the screenshots), rebuilt with
// this bot's own name, owner, prefix, version and categories. The picture, the verified
// order-card quote and the "See all options" pick-list are added by the sender in index.js.
function referenceListMenu({ name, ownerName, prefix, version, library, categories = [], total, intro = '' }) {
  const rows = categories.filter((category) => category && category.label && category.count > 0)
  const commandTotal = Number.isInteger(total) ? total : rows.reduce((sum, category) => sum + category.count, 0)
  const lines = [
    `*${name}*`,
    '',
    '▢ ./Informação',
    '│',
    `├─ ▢ Author: ${ownerName}`,
    `├─ ▢ Prefix: ${prefix}`,
    `├─ ▢ Action: ${name}`,
    `├─ ▢ Version: ${version}`,
    `├─ ▢ Commands: ${commandTotal}`,
    '├─ ▢ Type: ( CommonJs )',
    `├─ ▢ Library: ${String(library || 'Baileys').replace(/^@whiskeysockets\//, '').replace(/^baileys$/i, 'Baileys')}`,
    '│',
    '├─ ./ThankTo',
    `│  ├─ ./#${ownerName}`,
    `│  └─ ./#${name}`,
    '│',
    '▢ ./Menu List',
    '│'
  ]
  rows.forEach((category, index) => {
    const branch = index === rows.length - 1 ? '└─' : '├─'
    lines.push(`${branch} ./#${String(index + 1).padStart(2, '0')} *${category.label}* · ${category.count}`)
  })
  lines.push(
    `└─ ${name}`,
    '',
    `🎴 *Live games:* ${prefix}blackjack · ${prefix}games`,
    `_Need something? Try ${prefix}help <section> · ${prefix}menulist_`
  )
  if (intro) lines.push('', intro)
  return lines.join('\n')
}
function iphoneMenu({ name, stats }) {
  return [
    `*${name}*`, '', '*Information*', '──────────────',
    `*Owner:* ${stats.Owner}`,
    `*Prefix:* ${stats.Prefix}`,
    `*Version:* ${stats.Version}`,
    `*Uptime:* ${stats.Uptime}`,
    `*RAM:* ${stats.RAM}`,
    `*Mode:* ${stats.Mode}`,
    `*Commands:* ${stats.Commands}`,
    `*Runtime:* ${stats.Runtime}`, '',
    `Hello! 👋 Welcome to ${name}.`,
    'Select a category below, check Ping, or contact Owner.',
    '_Live games: open Games to play Blackjack._'
  ].join('\n')
}

module.exports = { MENU_STYLES, MENU_STYLE_NAMES, resolveMenuStyle, menustyleDecision, collectMenuStats, statsHeader, iphoneMenu, referenceListMenu }
