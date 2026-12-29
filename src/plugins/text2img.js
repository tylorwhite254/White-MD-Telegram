'use strict'

// Port of OktzO/oktz-rs's .text2img command; see THIRD_PARTY_NOTICES.md.
const { fetchImageUrl, safeErrorMessage } = require('../lib/ai-image-provider')

function imageEndpoint(prompt, apiKey) {
  const url = new URL('https://firefly.maiku.my.id/api/deepai')
  url.searchParams.set('apikey', apiKey)
  url.searchParams.set('prompt', prompt)
  return url
}

module.exports = {
  command: 'text2img',
  category: 'ai',
  description: 'generate an image from a text prompt',
  usage: '.text2img <prompt>',

  async execute({ socket, jid, args = [], message, prefix = '.' }) {
    const prompt = args.join(' ').trim()
    if (!prompt) {
      return socket.sendMessage(jid, {
        text: `Text to image\n\nUsage: ${prefix}text2img <prompt>\nExample: ${prefix}text2img a quiet cabin in a snowy forest`
      }, { quoted: message })
    }

    const apiKey = String(process.env.FIREFLY_API_KEY || '').trim()
    if (!apiKey) {
      return socket.sendMessage(jid, {
        image: { url: require('../lib/ai-providers').freeImageUrl(prompt) },
        caption: `Generated image\nPrompt: ${prompt.slice(0, 800)}`
      }, { quoted: message })
    }

    await socket.sendMessage(jid, { text: 'Generating your image…' }, { quoted: message })
    let imageUrl
    try {
      imageUrl = await fetchImageUrl(
        imageEndpoint(prompt, apiKey),
        'Firefly image generator',
        (data) => data?.data?.data?.output_url
      )
    } catch (error) {
      const detail = safeErrorMessage(error)
      console.error('[text2img] image generation failed:', detail)
      return socket.sendMessage(jid, {
        text: `Text-to-image failed: ${detail}`
      }, { quoted: message })
    }

    return socket.sendMessage(jid, {
      image: { url: imageUrl },
      caption: `Generated image\nPrompt: ${prompt.slice(0, 800)}`
    }, { quoted: message })
  }
}
