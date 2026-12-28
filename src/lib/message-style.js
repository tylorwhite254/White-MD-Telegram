'use strict'

/**
 * Extra looks for bot replies:
 *  - "verifiedQuote": replies appear as a reply to a verified "WhatsApp Business" status.
 *  - "channelContext": replies show "Forwarded many times" and, when the channel id is set, the channel name.
 * Turn them off with FANCY_REPLIES=off.
 */
function fancyEnabled() {
  return String(process.env.FANCY_REPLIES || 'on').toLowerCase() !== 'off'
}

function verifiedQuote(title = 'WhatsApp Business') {
  if (!fancyEnabled()) return undefined
  return {
    key: { remoteJid: 'status@broadcast', participant: '0@s.whatsapp.net', fromMe: false, id: 'WHITEMDVERIFIED' },
    message: {
      contactMessage: {
        displayName: title,
        vcard: `BEGIN:VCARD\nVERSION:3.0\nN:;${title};;;\nFN:${title}\nORG:${title}\nTEL;type=CELL;type=VOICE;waid=0:+0\nEND:VCARD`
      }
    }
  }
}

function channelContext({ channelJid, channelName } = {}) {
  if (!fancyEnabled()) return {}
  const context = { isForwarded: true, forwardingScore: 999 }
  if (channelJid && /@newsletter$/.test(channelJid)) {
    context.forwardedNewsletterMessageInfo = { newsletterJid: channelJid, newsletterName: channelName || 'Channel', serverMessageId: -1 }
  }
  return context
}

// Menu quote: a verified "WhatsApp Business • Status" order card with a small photo on its
// right end (assets/menu-quote-thumb.jpeg), shown right above the menu picture/video.
let quoteThumb
function menuQuoteThumb() {
  if (quoteThumb !== undefined) return quoteThumb
  try {
    quoteThumb = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'assets', 'menu-quote-thumb.jpeg'))
  } catch {
    quoteThumb = null
  }
  return quoteThumb
}

function menuQuote(title = 'WhatsApp Business', itemName = 'WhiteMD') {
  if (!fancyEnabled()) return undefined
  const thumb = menuQuoteThumb()
  if (!thumb) return verifiedQuote(title)
  return {
    key: { remoteJid: 'status@broadcast', participant: '0@s.whatsapp.net', fromMe: false, id: 'WHITEMDMENUQUOTE' },
    message: {
      orderMessage: {
        orderId: '7262021997164101',
        thumbnail: thumb,
        itemCount: 1,
        status: 1,
        surface: 1,
        message: itemName,
        orderTitle: title,
        sellerJid: '0@s.whatsapp.net',
        token: 'AR4flJ+gzJw9zdUj+RpekLK8gqSiyei/OVDUFQRcmFmqqQ==',
        totalAmount1000: '720000000',
        totalCurrencyCode: 'XXX'
      }
    }
  }
}

module.exports = { verifiedQuote, menuQuote, channelContext, fancyEnabled }
