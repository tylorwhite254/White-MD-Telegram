'use strict'

// Loading / typing placeholders, matching the reference bots: a circle spinner while the
// command list or a live game is prepared, and three dots while an AI reply is typed.
// The placeholder message itself is sent, edited and removed by startCommandLoader in
// src/index.js; this module only decides what each frame says, so it can be tested alone.
const SPINNER = ['◐', '◓', '◑', '◒']
const DOTS = ['●○○', '○●○', '○○●', '○●○']
const MENU_COMMANDS = new Set(['menu', 'help', 'menutext', 'allmenu', 'menulist', 'menustyle'])
const LIVE_GAME_COMMANDS = new Set(['blackjack', 'bj', 'games', 'game', 'hangman', 'rps', 'casino'])

function isMenuCommand(command) {
  const name = String(command || '').toLowerCase()
  return MENU_COMMANDS.has(name) || name.startsWith('category:')
}

function isLiveGameCommand(command) {
  return LIVE_GAME_COMMANDS.has(String(command || '').toLowerCase())
}

function loadingText({ command, botName = 'WhiteMD Beta', prefix = '.', frame = 0, isAi = false } = {}) {
  const spinner = SPINNER[Math.abs(frame) % SPINNER.length]
  if (isMenuCommand(command)) {
    return `${spinner}  _Please wait a moment, ${botName} is preparing the command list..._`
  }
  if (isLiveGameCommand(command)) {
    return `${spinner}  _Please wait a moment, ${botName} is preparing the live game..._`
  }
  if (isAi) return `${DOTS[Math.abs(frame) % DOTS.length]}  _${botName} is typing..._`
  return `${spinner}  _Loading ${prefix}${command}..._`
}

module.exports = { SPINNER, DOTS, MENU_COMMANDS, LIVE_GAME_COMMANDS, isMenuCommand, isLiveGameCommand, loadingText }
