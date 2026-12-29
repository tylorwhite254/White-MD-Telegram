'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { referenceListMenu } = require('../src/lib/menu-presentation')
const { loadingText, isMenuCommand, isLiveGameCommand } = require('../src/lib/loading')
const { blackjackSvg } = require('../src/lib/blackjack-card')
const { createTable, deal, stand } = require('../src/lib/blackjack')

test('reference list menu keeps the screenshot layout with WhiteMD details and categories', () => {
  const text = referenceListMenu({
    name: 'WhiteMD Beta',
    ownerName: 'Tylor White',
    prefix: '.',
    version: '0.1.0',
    library: '@whiskeysockets/baileys',
    categories: [
      { label: 'Downloads', count: 20 },
      { label: 'Games', count: 37 },
      { label: 'Owner', count: 71 }
    ]
  })
  for (const value of [
    '▢ ./Informação',
    '├─ ▢ Author: Tylor White',
    '├─ ▢ Prefix: .',
    '├─ ▢ Action: WhiteMD Beta',
    '├─ ▢ Version: 0.1.0',
    '├─ ▢ Commands: 128',
    '├─ ▢ Type: ( CommonJs )',
    '├─ ▢ Library: Baileys',
    '├─ ./ThankTo',
    '▢ ./Menu List',
    '├─ ./#01 *Downloads* · 20',
    '├─ ./#02 *Games* · 37',
    '└─ ./#03 *Owner* · 71',
    '🎴 *Live games:* .blackjack · .games'
  ]) assert.ok(text.includes(value), value)
  for (const other of ['Moonson', 'NEXORA', 'YONO', 'Axle']) assert.ok(!text.includes(other), other)
})

test('list style sends one catalog card with See all options and Menu/Info/Live games', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  const listMenu = source.slice(source.indexOf('async function sendListMenu('), source.indexOf('// One message: the menu picture'))
  for (const value of [
    'referenceListMenu({',
    'image: await menuHeaderImage(menuConfig)',
    "list: { title: 'See all options', sectionTitle: 'Select Command Category', rows: menuCategoryRows(menuConfig) }",
    "text: '☰ Menu'",
    "text: 'ℹ️ Info'",
    "text: '🎴 Live games'",
    "quoted: menuQuote('WhatsApp Business', BOT_NAME)",
    'contextInfo: menuContext()'
  ]) assert.ok(listMenu.includes(value), value)
  assert.ok(source.includes("getMenuStyle() === 'list'"))
  // MENU.js bundled menu photos must survive loadMenu(), not be dropped on the floor.
  assert.ok(source.includes('menuLocalMedia: Array.isArray(menu.menuLocalMedia) ? menu.menuLocalMedia : []'))
})

test('loading frames prepare the command list and live games, with typing for AI', () => {
  assert.match(loadingText({ command: 'menu', botName: 'WhiteMD Beta' }), /Please wait a moment, WhiteMD Beta is preparing the command list\.\.\./)
  assert.match(loadingText({ command: 'category:games', botName: 'WhiteMD Beta' }), /preparing the command list/)
  assert.match(loadingText({ command: 'blackjack', botName: 'WhiteMD Beta' }), /preparing the live game/)
  assert.match(loadingText({ command: 'ai', botName: 'WhiteMD Beta', isAi: true }), /WhiteMD Beta is typing/)
  assert.match(loadingText({ command: 'ping', prefix: '.' }), /Loading \.ping/)
  assert.equal(isMenuCommand('menutext'), true)
  assert.equal(isLiveGameCommand('bj'), true)
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  // Typing presence is throttled and paused, and menu sends run behind the loader.
  assert.ok(source.includes("presenceThrottle.allow(jid)"))
  assert.ok(source.includes("socket.sendPresenceUpdate('composing', jid)"))
  assert.ok(source.includes("socket.sendPresenceUpdate('paused', jid)"))
  assert.ok(source.includes("withMenuLoader(jid, message, command, () => sendMenu(jid, requesterJid(message, jid)))"))
})

test('live blackjack card shows bet chips, prompt and score line', () => {
  const table = { ...createTable(), wins: 2, losses: 1, pushes: 1 }
  const svg = blackjackSvg(table)
  for (const value of ['BLACKJACK LIVE - WHITE MD', 'VIRTUAL BALANCE', '1000 coins', 'Choose your bet, then tap DEAL.', '>10</text>', '>50</text>', '>100</text>', '>250</text>', '>500</text>', 'Wins: 2 · Losses: 1 · Pushes: 1']) {
    assert.ok(svg.includes(value), value)
  }
})

test('blackjack score line counts settled hands', () => {
  const deck = [
    { rank: '9', suit: '♠' }, { rank: '10', suit: '♥' },
    { rank: '8', suit: '♣' }, { rank: '7', suit: '♦' },
    { rank: '5', suit: '♠' }
  ]
  // deal() draws from the end: player 5+8=13, dealer 7+10=17, stand loses.
  const settled = stand(deal(createTable(), deck))
  assert.equal(settled.wins, 0)
  assert.equal(settled.losses, 1)
  assert.equal(settled.pushes, 0)
})
