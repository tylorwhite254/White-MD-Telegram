const test = require('node:test')
const assert = require('node:assert/strict')
const { parseEmojis, emojiCode, findEmojiMix } = require('../src/lib/emojimix')

test('emojimix parses two emojis with or without a separator', () => {
  assert.deepEqual(parseEmojis('😎 🔥'), ['😎', '🔥'])
  assert.deepEqual(parseEmojis('😎🔥'), ['😎', '🔥'])
  assert.deepEqual(parseEmojis('hello'), [])
  assert.equal(emojiCode('❤️'), 'u2764-ufe0f')
})

test('emojimix finds real Emoji Kitchen mixes instantly', async () => {
  assert.match(await findEmojiMix('😎', '🔥'), /gstatic\.com\/android\/keyboard\/emojikitchen\//)
  assert.match(await findEmojiMix('❤️', '😂'), /u2764-ufe0f_u1f602\.png$/)
  assert.equal(await findEmojiMix('😎', 'x'), null)
})
