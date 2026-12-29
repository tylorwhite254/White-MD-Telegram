'use strict'

// Port of OktzO/oktz-rs's .anime-gen command; see THIRD_PARTY_NOTICES.md.
const { fetchImageUrl, safeErrorMessage } = require('../lib/ai-image-provider')

function imageEndpoint(prompt, apiKey) {
  const url = new URL('https://api.neoxr.eu/api/ai-anime')
  url.searchParams.set('q', prompt)
  url.searchParams.set('apikey', apiKey)
  return url
}

module.exports = {
  command: 'anime-gen',
  aliases: ['animegen', 'aianimegen', 'genai-anime'],
  category: 'ai',
  description: 'generate anime artwork from a text prompt',
  usage: '.anime-gen <prompt>',

  async execute({ socket, jid, args = [], message, prefix = '.' }) {
    const prompt = args.join(' ').trim()
    if (!prompt) {
      return socket.sendMessage(jid, {
        text: `Anime art generator\n\nUsage: ${prefix}anime-gen <prompt>\nExample: ${prefix}anime-gen a cheerful anime fox in a garden`
      }, { quoted: message })
    }

    const apiKey = String(process.env.NEOXR_API_KEY || '').trim()
    if (!apiKey) {
      return socket.sendMessage(jid, {
        image: { url: require('../lib/ai-providers').freeImageUrl(`${prompt}, anime style`) },
        caption: `Anime artwork\nPrompt: ${prompt.slice(0, 800)}`
      }, { quoted: message })
    }

    await socket.sendMessage(jid, { text: 'Generating anime artwork…' }, { quoted: message })
    let imageUrl
    try {
      imageUrl = await fetchImageUrl(
        imageEndpoint(prompt, apiKey),
        'NeoXR anime generator',
        (data) => data?.status && data?.data?.url
      )
    } catch (error) {
      const detail = safeErrorMessage(error)
      console.error('[anime-gen] image generation failed:', detail)
      return socket.sendMessage(jid, {
        text: `Anime image generation failed: ${detail}`
      }, { quoted: message })
    }

    return socket.sendMessage(jid, {
      image: { url: imageUrl },
      caption: `Anime artwork\nPrompt: ${prompt.slice(0, 800)}`
    }, { quoted: message })
  }
}
