"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = {
    command: 'meme',
    aliases: ['cheems', 'memes'],
    category: 'fun',
    description: 'Get a random cheems meme with buttons for another meme or joke',
    usage: '.meme',
    async handler(sock, message, args, context) {
        const chatId = context.chatId || message.key.remoteJid;
        try {
            const res = await fetch('https://meme-api.com/gimme', { signal: AbortSignal.timeout(20000) });
            if (!res.ok)
                throw new Error(`API request failed with status ${res.status}`);
            const data = await res.json();
            if (data?.url) {
                await sock.sendMessage(chatId, {
                    image: { url: data.url },
                    caption: `😂 ${data.title || "Here's your meme!"}`,
                }, { quoted: message });
            }
            else {
                await sock.sendMessage(chatId, {
                    text: '❌ The API did not return a valid image.',
                    quoted: message
                });
            }
        }
        catch (error) {
            console.error('Meme Command Error:', error);
            await sock.sendMessage(chatId, {
                text: '❌ Failed to fetch meme. Please try again later.',
                quoted: message
            });
        }
    }
};
