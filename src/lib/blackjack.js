'use strict'

const BETS = [10, 50, 100, 250, 500]
const SUITS = ['♠', '♥', '♦', '♣']
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']

function handValue(cards) {
  let total = 0
  let aces = 0
  for (const card of cards) {
    if (card.rank === 'A') {
      total += 11
      aces++
    } else {
      total += ['J', 'Q', 'K'].includes(card.rank) ? 10 : Number(card.rank)
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10
    aces--
  }
  return total
}

function shuffledDeck(random = Math.random) {
  const deck = SUITS.flatMap((suit) => RANKS.map((rank) => ({ rank, suit })))
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return deck
}

function createTable() {
  return {
    balance: 1000,
    bet: 100,
    playerCards: [],
    dealerCards: [],
    deck: [],
    active: false,
    doubled: false,
    wins: 0,
    losses: 0,
    pushes: 0,
    result: 'Choose a bet, then deal to start.'
  }
}

function copyTable(table) {
  return {
    ...table,
    playerCards: [...table.playerCards],
    dealerCards: [...table.dealerCards],
    deck: [...table.deck]
  }
}

function draw(table) {
  const card = table.deck.pop()
  if (!card) throw new Error('The deck is empty. Start a new round.')
  return card
}

function finish(table, outcome, text) {
  table.active = false
  table.result = text
  // Live-table score line shown under the cards (Wins · Losses · Pushes).
  table.wins = table.wins || 0
  table.losses = table.losses || 0
  table.pushes = table.pushes || 0
  if (outcome === 'win' || outcome === 'natural') table.wins += 1
  else if (outcome === 'push') table.pushes += 1
  else table.losses += 1
  if (outcome === 'win') table.balance += table.bet * 2
  if (outcome === 'natural') table.balance += table.bet * 2.5
  if (outcome === 'push') table.balance += table.bet
  return table
}

function dealerPlay(table) {
  while (handValue(table.dealerCards) < 17) table.dealerCards.push(draw(table))
  const player = handValue(table.playerCards)
  const dealer = handValue(table.dealerCards)
  if (dealer > 21 || player > dealer) return finish(table, 'win', dealer > 21 ? 'Dealer busts — you win!' : 'You win!')
  if (player === dealer) return finish(table, 'push', 'Push — your bet is returned.')
  return finish(table, 'loss', 'Dealer wins this round.')
}

function setBet(table, bet) {
  if (table.active) throw new Error('Finish the current hand before changing your bet.')
  const amount = Number(bet)
  if (!BETS.includes(amount)) throw new Error(`Choose a listed bet: ${BETS.join(', ')} virtual coins.`)
  if (amount > table.balance) throw new Error('Your virtual-coin balance is too low for that bet.')
  const next = copyTable(table)
  next.bet = amount
  next.result = 'Bet selected. Deal when ready.'
  return next
}

function deal(table, deck = shuffledDeck()) {
  if (table.active) throw new Error('Finish the current hand first.')
  if (table.bet > table.balance) throw new Error('Your virtual-coin balance is too low. Choose a smaller bet.')
  const next = copyTable(table)
  next.deck = [...deck]
  next.playerCards = []
  next.dealerCards = []
  next.active = true
  next.doubled = false
  next.balance -= next.bet
  next.playerCards.push(draw(next))
  next.dealerCards.push(draw(next))
  next.playerCards.push(draw(next))
  next.dealerCards.push(draw(next))

  const playerNatural = handValue(next.playerCards) === 21
  const dealerNatural = handValue(next.dealerCards) === 21
  if (playerNatural && dealerNatural) return finish(next, 'push', 'Both have Blackjack — push.')
  if (playerNatural) return finish(next, 'natural', 'Blackjack! You win 3:2.')
  if (dealerNatural) return finish(next, 'loss', 'Dealer has Blackjack.')
  next.result = 'Your move — hit, stand, or double down.'
  return next
}

function hit(table) {
  if (!table.active) throw new Error('Deal a hand first.')
  const next = copyTable(table)
  next.playerCards.push(draw(next))
  const score = handValue(next.playerCards)
  if (score > 21) return finish(next, 'loss', `Bust at ${score}. Dealer wins.`)
  if (score === 21) return dealerPlay(next)
  next.result = `You have ${score}. Hit again or stand.`
  return next
}

function stand(table) {
  if (!table.active) throw new Error('Deal a hand first.')
  return dealerPlay(copyTable(table))
}

function doubleDown(table) {
  if (!table.active || table.playerCards.length !== 2 || table.doubled) {
    throw new Error('Double down is available only on your first move.')
  }
  if (table.balance < table.bet) throw new Error('You need enough virtual coins to match your bet.')
  const next = copyTable(table)
  next.balance -= next.bet
  next.bet *= 2
  next.doubled = true
  next.playerCards.push(draw(next))
  const score = handValue(next.playerCards)
  if (score > 21) return finish(next, 'loss', `Double-down bust at ${score}. Dealer wins.`)
  return dealerPlay(next)
}

function newRound(table) {
  if (table.active) throw new Error('Finish the current hand before starting a new round.')
  return {
    ...copyTable(table),
    playerCards: [],
    dealerCards: [],
    deck: [],
    doubled: false,
    result: 'Choose a bet, then deal to start.'
  }
}

function refill(table) {
  if (table.active) throw new Error('Finish the current hand before refilling virtual coins.')
  return {
    ...newRound(table),
    balance: 1000,
    bet: 100,
    result: 'Your virtual balance is refilled to 1,000 coins.'
  }
}

module.exports = { BETS, createTable, deal, doubleDown, handValue, hit, newRound, refill, setBet, stand }
