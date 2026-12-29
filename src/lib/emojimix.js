'use strict'

// Google Emoji Kitchen mixes: https://www.gstatic.com/android/keyboard/
// emojikitchen/<release-date>/<left>/<left>_<right>.png
// A pair exists under exactly one release date and one ordering, so probe the
// known release dates (both orders, in parallel) and cache the answer.

const RELEASE_DATES = [
  '20201001', '20201027', '20201117', '20201223', '20210218', '20210521',
  '20210831', '20211115', '20220110', '20220203', '20220406', '20220511',
  '20220606', '20220720', '20220815', '20220823', '20220901', '20221026',
  '20221101', '20221107', '20221128', '20221208', '20230126', '20230216',
  '20230221', '20230301', '20230328', '20230418', '20230420', '20230503',
  '20230508', '20230511', '20230530', '20230605', '20230608', '20230628',
  '20230717', '20230803', '20230816', '20230821', '20230823', '20230913',
  '20231001', '20231010', '20231030', '20231113', '20231128', '20231211',
  '20240116', '20240206', '20240215', '20240304', '20240401', '20240418',
  '20240530', '20240610', '20240710', '20240801', '20240916', '20241001',
  '20241021', '20241023', '20241029', '20241104', '20241111', '20241119',
  '20241125', '20241202', '20241209', '20250113', '20250123', '20250205',
  '20250225', '20250317', '20250407', '20250428', '20250519', '20250609',
  '20250630', '20250721', '20250811', '20250901', '20250922', '20251013',
  '20251103', '20251124', '20251215', '20260112', '20260202', '20260223',
  '20260316', '20260406', '20260427', '20260518', '20260608', '20260629',
  '20260720', '20260810', '20260831', '20260921', '20261012', '20261102',
  '20261123', '20261214'
]

const cache = new Map()
const MISS_TTL_MS = 60 * 60000

function emojiCode(emoji) {
  return [...emoji].map((char) => `u${char.codePointAt(0).toString(16)}`).join('-')
}

function parseEmojis(input) {
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })
  const parts = [...segmenter.segment(String(input || ''))]
    .map((part) => part.segment)
    .filter((part) => /\p{Extended_Pictographic}/u.test(part))
  return parts.slice(0, 2)
}

async function probe(url) {
  try {
    const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) })
    return response.ok ? url : null
  } catch {
    return null
  }
}

let mixerPromise = null
async function findEmojiMix(first, second) {
  // Fast path: the emoji-mixer package carries the full Emoji Kitchen table
  // (147k pairs), so the answer is instant with no probing.
  try {
    mixerPromise = mixerPromise || import('emoji-mixer')
    const mixer = await mixerPromise
    return mixer.default(first, second) || null
  } catch {
    mixerPromise = null
  }
  const a = emojiCode(first)
  const b = emojiCode(second)
  const key = [a, b].sort().join('|')
  const cached = cache.get(key)
  if (cached && (cached.url || Date.now() - cached.at < MISS_TTL_MS)) return cached.url

  const candidates = []
  for (const date of RELEASE_DATES) {
    candidates.push(`https://www.gstatic.com/android/keyboard/emojikitchen/${date}/${a}/${a}_${b}.png`)
    if (a !== b) candidates.push(`https://www.gstatic.com/android/keyboard/emojikitchen/${date}/${b}/${b}_${a}.png`)
  }
  // Probe with a wide pool and stop at the first hit, so a mix is found in
  // about a second instead of scanning release dates one batch at a time.
  const url = await new Promise((resolve) => {
    let index = 0
    let active = 0
    let done = false
    const finish = (value) => { if (!done) { done = true; resolve(value) } }
    const pump = () => {
      while (!done && active < 48 && index < candidates.length) {
        const candidate = candidates[index++]
        active++
        probe(candidate).then((hit) => {
          active--
          if (hit) finish(hit)
          else if (index >= candidates.length && active === 0) finish(null)
          else pump()
        })
      }
      if (index >= candidates.length && active === 0) finish(null)
    }
    pump()
  })
  cache.set(key, { url, at: Date.now() })
  if (cache.size > 500) cache.delete(cache.keys().next().value)
  return url
}

module.exports = { parseEmojis, emojiCode, findEmojiMix, RELEASE_DATES }
