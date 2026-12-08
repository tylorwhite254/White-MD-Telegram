'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createTable, deal, doubleDown, handValue, hit, newRound, refill, setBet, stand } = require('../src/lib/blackjack')

test('Blackjack values aces as eleven when possible and one when needed', () => {
  assert.equal(handValue([{ rank: 'A' }, { rank: '9' }]), 20)
  assert.equal(handValue([{ rank: 'A' }, { rank: '9' }, { rank: '5' }]), 15)
  assert.equal(handValue([{ rank: 'K' }, { rank: 'Q' }]), 20)
})

test('betting uses only listed virtual-coin amounts and refuses amounts over balance', () => {
  const table = createTable()
  assert.equal(setBet(table, 250).bet, 250)
  assert.throws(() => setBet(table, 25), /Choose a listed bet/)
  assert.throws(() => setBet({ ...table, balance: 50 }, 100), /too low/)
})

test('dealing deducts the wager and a natural Blackjack pays 3:2', () => {
  const deck = [
    { rank: '2', suit: '♣' },
    { rank: '7', suit: '♠' },
    { rank: 'K', suit: '♣' },
    { rank: '9', suit: '♥' },
    { rank: 'A', suit: '♠' }
  ]
  const table = deal(createTable(), deck)

  assert.equal(table.active, false)
  assert.equal(table.balance, 1150)
  assert.match(table.result, /Blackjack/)
})

test('hit, stand, and double down settle hands against the dealer', () => {
  const active = {
    ...createTable(),
    balance: 900,
    active: true,
    playerCards: [{ rank: '10', suit: '♠' }, { rank: '7', suit: '♦' }],
    dealerCards: [{ rank: '10', suit: '♣' }, { rank: '6', suit: '♥' }],
    deck: [{ rank: 'K', suit: '♠' }]
  }

  const bust = hit(active)
  assert.equal(bust.active, false)
  assert.match(bust.result, /Bust/)
  assert.equal(bust.balance, 900)

  const doubled = doubleDown({
    ...active,
    deck: [{ rank: '5', suit: '♥' }, { rank: '2', suit: '♠' }]
  })
  assert.equal(doubled.active, false)
  assert.equal(doubled.bet, 200)
  assert.equal(doubled.balance, 800)
  assert.match(doubled.result, /win|wins|Push|bust/i)

  const tied = stand({
    ...active,
    playerCards: [{ rank: '10', suit: '♠' }, { rank: '8', suit: '♦' }],
    dealerCards: [{ rank: '10', suit: '♣' }, { rank: '8', suit: '♥' }],
    deck: []
  })
  assert.equal(tied.balance, 1000)
  assert.match(tied.result, /Push/)
})

test('a new round clears cards but keeps the balance and bet', () => {
  const table = { ...createTable(), bet: 250, balance: 750, playerCards: [{ rank: '10', suit: '♠' }] }
  const next = newRound(table)
  assert.equal(next.bet, 250)
  assert.equal(next.balance, 750)
  assert.deepEqual(next.playerCards, [])
})

test('a player who loses all virtual coins can refill without affecting real money', () => {
  const next = refill({ ...createTable(), balance: 0 })
  assert.equal(next.balance, 1000)
  assert.equal(next.bet, 100)
  assert.throws(() => refill({ ...createTable(), active: true }), /Finish the current hand/)
})
