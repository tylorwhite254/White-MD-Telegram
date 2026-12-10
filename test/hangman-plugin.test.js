'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const gamesPlugin = require('../src/plugins/games')

test('hangman is playable, rejects repeated guesses, and completes a win', async () => {
  const sent = []
  const originalRandom = Math.random
  Math.random = () => 0
  const context = (args) => ({
    socket: { sendMessage: async (_jid, payload) => sent.push(payload.text) },
    jid: '120363000000000000@g.us',
    message: { key: { participantPn: '111@s.whatsapp.net' } },
    args,
    command: 'hangman'
  })

  try {
    await gamesPlugin.execute(context(['start']))
    assert.match(sent.at(-1), /Hangman started/)
    assert.doesNotMatch(sent.at(-1), /planet/)

    await gamesPlugin.execute(context(['guess', 'p']))
    await gamesPlugin.execute(context(['guess', 'p']))
    assert.match(sent.at(-1), /already guessed/)

    for (const letter of ['l', 'a', 'n', 'e', 't']) {
      await gamesPlugin.execute(context(['guess', letter]))
    }
    assert.match(sent.at(-1), /You won! The word was \*planet\*/)
  } finally {
    Math.random = originalRandom
  }
})
