'use strict'
const path = require('node:path')
const { handValue } = require('./blackjack')
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]))
function cardSvg(card, x, y, hidden = false) {
  const red = ['♥', '♦'].includes(card?.suit)
  const ink = red ? '#bc2d42' : '#172220'
  if (hidden) return `<g transform="translate(${x} ${y})"><rect width="90" height="130" rx="10" fill="#81213a" stroke="#ecd89c" stroke-width="3"/><rect x="8" y="8" width="74" height="114" rx="5" fill="url(#back)" stroke="#ecd89c"/><text x="45" y="85" text-anchor="middle" font-size="54" fill="#efd88d">♦</text></g>`
  return `<g transform="translate(${x} ${y})"><rect width="90" height="130" rx="10" fill="#fffcf2" stroke="#d9d7bf" stroke-width="2"/><text x="10" y="28" fill="${ink}" font-size="24" font-weight="700">${escape(card.rank)}</text><text x="10" y="53" fill="${ink}" font-size="23">${card.suit}</text><text x="45" y="90" fill="${ink}" text-anchor="middle" font-size="48">${card.suit}</text></g>`
}
function blackjackSvg(table) {
  const hand = (cards, y, hidden) => cards.map((card, i) => cardSvg(card, 65 + i * Math.min(105, 410 / Math.max(1, cards.length)), y, hidden && i > 0)).join('')
  const dealerScore = table.active ? '?' : handValue(table.dealerCards)
  const status = String(table.result).match(/.{1,48}(?:\s|$)|.{1,48}/g) || ['']
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="820" viewBox="0 0 600 820"><defs><linearGradient id="felt" x2="1" y2="1"><stop stop-color="#147448"/><stop offset="1" stop-color="#073b2b"/></linearGradient><pattern id="back" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M6 0L12 6 6 12 0 6Z" fill="none" stroke="#e4bd75" stroke-width=".7"/></pattern></defs><rect width="600" height="820" rx="30" fill="#12171f"/><rect x="16" y="16" width="568" height="788" rx="26" fill="url(#felt)" stroke="#bb9450" stroke-width="3"/><g font-family="DejaVu Sans, sans-serif"><text x="45" y="68" font-size="31" font-weight="700" fill="#f5db90">BLACKJACK LIVE</text><text x="45" y="97" font-size="15" fill="#b9d8c5">WHITE MD · Dealer stands at 17</text><rect x="40" y="119" width="520" height="73" rx="18" fill="#103a2b" stroke="#759c73"/><text x="60" y="145" font-size="14" fill="#afc7b6">VIRTUAL BALANCE</text><text x="60" y="176" font-size="25" font-weight="700" fill="#f4d37f">${table.balance} coins</text><text x="389" y="145" font-size="14" fill="#afc7b6">BET</text><text x="389" y="176" font-size="25" font-weight="700" fill="#f4d37f">${table.bet}</text><rect x="40" y="214" width="520" height="213" rx="20" fill="#125334" stroke="#24c666" stroke-width="2"/><text x="60" y="247" fill="#c8e8d2" font-size="20">DEALER · ${table.dealerCards.length ? dealerScore : '?'}</text>${hand(table.dealerCards, 274, table.active)}<rect x="40" y="449" width="520" height="213" rx="20" fill="#172c39" stroke="#408cf9" stroke-width="2"/><text x="60" y="482" fill="#d2e9ee" font-size="20">YOU · ${handValue(table.playerCards)}</text>${hand(table.playerCards, 509, false)}<rect x="40" y="683" width="520" height="75" rx="18" fill="#0b2c23"/>${status.slice(0,2).map((line, i) => `<text x="300" y="${714 + i * 22}" text-anchor="middle" font-size="17" fill="#eff5e9">${escape(line.trim())}</text>`).join('')}<text x="300" y="786" text-anchor="middle" font-size="13" fill="#b5c9b7">Virtual coins only · no cash value · controls below</text></g></svg>`
}
function renderBlackjackCard(table) {
  const { Resvg } = require('@resvg/resvg-js')
  return new Resvg(blackjackSvg(table), { font: { fontFiles: [path.join(__dirname, '../../assets/card-font.ttf')], loadSystemFonts: true } }).render().asPng()
}
module.exports = { blackjackSvg, renderBlackjackCard }
