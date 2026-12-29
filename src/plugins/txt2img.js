'use strict'

// Port of OktzO/oktz-rs's .txt2img command; see THIRD_PARTY_NOTICES.md.
const { fetchImageUrl, safeErrorMessage } = require('../lib/ai-image-provider')

const STYLES = ['photorealistic', 'digital-art', 'impressionist', 'anime', 'fantasy', 'sci-fi', 'vintage']

function imageEndpoint(prompt, apiKey) {
  const url = new URL('https://api.neoxr.eu/api/stablediff')
  url.searchParams.set('prompt', prompt)
  url.searchParams.set('model', 'default')
  url.searchParams.set('orientation', 'potrait')
  url.searchParams.set('apikey', apiKey)
  return url
}

module.exports = {
  command: 'txt2img',
  category: 'ai',
  description: 'generate a styled image from a text prompt with NeoXR',
  usage: '.txt2img <prompt> [| style]',

  async execute({ socket, jid, args = [], message, prefix = '.' }) {
    const input = args.join(' ').trim()
    if (!input) {
      return socket.sendMessage(jid, {
        text: `NeoXR text-to-image\n\nUsage: ${prefix}txt2img <prompt> [| style]\nStyles: ${STYLES.join(', ')}\nExample: ${prefix}txt2img a red fox in a garden | anime`
      }, { quoted: message })
    }

    const [rawPrompt, rawStyle = ''] = input.split('|', 2)
    const prompt = rawPrompt.trim()
    const style = rawStyle.trim().toLowerCase()
    if (!prompt) {
      return socket.sendMessage(jid, { text: 'Enter a prompt before the optional style.' }, { quoted: message })
    }
    if (style && !STYLES.includes(style)) {
      return socket.sendMessage(jid, {
        text: `Unknown style "${style}". Choose: ${STYLES.join(', ')}`
      }, { quoted: message })
    }

    const apiKey = String(process.env.NEOXR_API_KEY || '').trim()
    if (!apiKey) {
      const styled = style ? `${prompt}, ${style} style` : prompt
      return socket.sendMessage(jid, {
        image: { url: require('../lib/ai-providers').freeImageUrl(styled) },
        caption: `Generated image\nPrompt: ${styled.slice(0, 800)}`
      }, { quoted: message })
    }

    const styledPrompt = style ? `${prompt}, ${style} style` : prompt
    await socket.sendMessage(jid, { text: 'Generating your image…' }, { quoted: message })
    let imageUrl
    try {
      imageUrl = await fetchImageUrl(
        imageEndpoint(styledPrompt, apiKey),
        'NeoXR text-to-image',
        (data) => data?.data?.url
      )
    } catch (error) {
      const detail = safeErrorMessage(error)
      console.error('[txt2img] image generation failed:', detail)
      return socket.sendMessage(jid, {
        text: `NeoXR image generation failed: ${detail}`
      }, { quoted: message })
    }

    return socket.sendMessage(jid, {
      image: { url: imageUrl },
      caption: `${styledPrompt.slice(0, 800)}`
    }, { quoted: message })
  }
}
