'use strict'

const { sendButtons } = require('../lib/buttons')
const { renderBlackjackCard } = require('../lib/blackjack-card')
const { BETS, createTable, deal, doubleDown, handValue, hit, newRound, refill, setBet, stand } = require('../lib/blackjack')

const tables = new Map()
const MAX_TABLES = 1000

function playerKey(jid, message) {
  const sender = message?.key?.participant || message?.key?.remoteJid || jid
  const normalized = String(sender).replace(/:\d+(?=@)/, '')
  return `${jid}:${normalized}`
}

function cardsText(cards) {
  return cards.map((card) => `${card.rank}${card.suit}`).join('  ') || '—'
}

function render(table) {
  const dealerCards = table.active
    ? `${cardsText(table.dealerCards.slice(0, 1))}  🂠`
    : `${cardsText(table.dealerCards)}${table.dealerCards.length ? `  ·  ${handValue(table.dealerCards)}` : ''}`
  const playerCards = `${cardsText(table.playerCards)}${table.playerCards.length ? `  ·  ${handValue(table.playerCards)}` : ''}`
  return [
    '🎴 *BLACKJACK · LIVE TABLE*',
    '',
    `🪙 Balance: *${table.balance}* virtual coins`,
    `🎯 Bet: *${table.bet}*`,
    '',
    `🕴 Dealer: ${dealerCards}`,
    `🙋 You: ${playerCards}`,
    '',
    table.result,
    '',
    '_Virtual coins only · no cash value_'
  ].join('\n')
}

function tableControls(table, prefix) {
  const command = (action) => `${prefix}blackjack ${action}`
  const buttons = table.active
    ? [
        { id: command('hit'), text: '👊 Hit' },
        { id: command('stand'), text: '✋ Stand' },
        ...(table.playerCards.length === 2 && !table.doubled && table.balance >= table.bet
          ? [{ id: command('double'), text: '⚡ Double down' }]
          : [])
      ]
    : [
        { id: command('deal'), text: '🎴 Deal' },
        { id: command('new'), text: '🔄 New round' }
      ]
  const controls = { buttons }
  if (!table.active) {
    const rows = table.balance < Math.min(...BETS)
      ? [{ id: command('refill'), title: '🪙 Refill coins', description: 'Get a fresh virtual balance' }]
      : BETS.filter((amount) => amount <= table.balance).map((amount) => ({
          id: command(`bet ${amount}`),
          title: `🪙 Bet ${amount}`,
          description: amount === table.bet ? 'Current bet' : 'Set virtual-coin bet'
        }))
    controls.list = { title: 'Choose bet', sectionTitle: 'Blackjack', rows }
  }
  return controls
}

module.exports = {
  command: ['blackjack', 'bj'],
  category: 'games',
  description: 'play live Blackjack with virtual coins',

  async execute({ socket, message, jid, args, prefix = '.' }) {
    const key = playerKey(jid, message)
    let table = tables.get(key) || createTable()
    const action = String(args[0] || '').toLowerCase()

    try {
      if (action === 'bet') table = setBet(table, args[1])
      else if (action === 'deal') table = deal(table)
      else if (action === 'hit') table = hit(table)
      else if (action === 'stand') table = stand(table)
      else if (action === 'double') table = doubleDown(table)
      else if (action === 'new') table = newRound(table)
      else if (action === 'refill') table = refill(table)
      else if (action) throw new Error('Choose bet, deal, hit, stand, double, new, or refill.')
    } catch (error) {
      table.result = error.message
    }

    if (tables.has(key)) tables.delete(key)
    tables.set(key, table)
    if (tables.size > MAX_TABLES) tables.delete(tables.keys().next().value)

    let image
    try { image = renderBlackjackCard(table) } catch (error) { console.warn('[blackjack] Card rendering unavailable; using text:', error.message) }
    await sendButtons(socket, jid, {
      image, text: render(table),
      footer: 'Blackjack · virtual coins only',
      ...tableControls(table, prefix)
    }, { quoted: message })
  }
}
