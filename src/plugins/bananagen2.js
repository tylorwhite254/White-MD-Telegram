'use strict'

// Port of OktzO/oktz-rs's .bananagen2 command; see THIRD_PARTY_NOTICES.md.
const { fetchImageUrl, safeErrorMessage } = require('../lib/ai-image-provider')

const ENDPOINT = 'https://api.yuulabs.web.id/api/ai/flux-img'

module.exports = {
  command: 'bananagen2',
  category: 'ai',
  description: 'generate an image with YuuLabs Flux',
  usage: '.bananagen2 <prompt>',

  async execute({ socket, jid, args = [], message, prefix = '.' }) {
    const prompt = args.join(' ').trim()
    if (!prompt) {
      return socket.sendMessage(jid, {
        text: `YuuLabs Flux image generator\n\nUsage: ${prefix}bananagen2 <prompt>\nExample: ${prefix}bananagen2 a tiny robot tending a garden`
      }, { quoted: message })
    }

    await socket.sendMessage(jid, { text: 'Generating your image…' }, { quoted: message })
    let imageUrl
    try {
      imageUrl = await fetchImageUrl(
        ENDPOINT,
        'YuuLabs Flux image generator',
        (data) => data?.status && data?.result?.url,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ message: prompt, ratio: '1:1' })
        }
      )
    } catch (error) {
      const detail = safeErrorMessage(error)
      console.error('[bananagen2] image generation failed:', detail)
      return socket.sendMessage(jid, {
        text: `Image generation failed: ${detail}`
      }, { quoted: message })
    }

    return socket.sendMessage(jid, {
      image: { url: imageUrl },
      caption: `Generated with YuuLabs Flux\nPrompt: ${prompt.slice(0, 800)}`
    }, { quoted: message })
  }
}
