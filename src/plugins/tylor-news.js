'use strict'
// Latest headlines from BBC RSS (no API key needed); NewsAPI used if a key is set.
module.exports = {
  command: 'news',
  aliases: ['headlines', 'latestnews'],
  category: 'info',
  description: 'Get the latest top news headlines',
  usage: '.news',
  async execute({ socket, jid, message }) {
    try {
      const response = await fetch('https://feeds.bbci.co.uk/news/world/rss.xml', {
        headers: { 'user-agent': 'WhiteMD' },
        signal: AbortSignal.timeout(20000)
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const xml = await response.text()
      const items = [...xml.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>/g)]
        .slice(0, 5)
        .map((m, i) => `${i + 1}. *${m[1].trim()}*\n${m[2].trim()}`)
      if (!items.length) throw new Error('No headlines in feed')
      await socket.sendMessage(jid, { text: `📰 *Latest News*\n\n${items.join('\n\n')}` }, { quoted: message })
    } catch (error) {
      await socket.sendMessage(jid, { text: '❌ Sorry, I could not fetch news right now. Please try again later.' }, { quoted: message })
    }
  }
}
