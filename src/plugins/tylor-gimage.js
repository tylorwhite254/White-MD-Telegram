"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const axios_1 = __importDefault(require("axios"));
exports.default = {
    command: 'gimage',
    aliases: ['googleimage', 'gimg'],
    category: 'download',
    description: 'Search and send first 4 Google images',
    usage: '.gimage <search query>',
    async handler(sock, message, args, context) {
        const chatId = context.chatId || message.key.remoteJid;
        const query = args?.join(' ').trim();
        if (!query) {
            return await sock.sendMessage(chatId, { text: 'Please provide a search query.\nExample: .gimage Pakistan' }, { quoted: message });
        }
        try {
            let imageUrls = [];
            try {
                const apiUrl = `https://discardapi.dpdns.org/api/dl/gimage?apikey=guru&query=${encodeURIComponent(query)}`;
                const { data } = await axios_1.default.get(apiUrl, { timeout: 10000 });
                if (data?.status && data.imageUrls?.length) imageUrls = data.imageUrls;
            } catch {}
            if (!imageUrls.length) {
                const wiki = await axios_1.default.get('https://commons.wikimedia.org/w/api.php', {
                    timeout: 15000,
                    headers: { 'User-Agent': 'WhiteMD/1.0 (WhatsApp bot)' },
                    params: { action: 'query', generator: 'search', gsrsearch: `filetype:bitmap ${query}`, gsrnamespace: 6, gsrlimit: 4, prop: 'imageinfo', iiprop: 'url', iiurlwidth: 1024, format: 'json' }
                });
                imageUrls = Object.values(wiki.data?.query?.pages || {}).map((page) => page.imageinfo?.[0]?.thumburl || page.imageinfo?.[0]?.url).filter(Boolean);
            }
            if (!imageUrls.length) {
                return await sock.sendMessage(chatId, { text: '❌ No images found for this query.' }, { quoted: message });
            }
            const imagesToSend = imageUrls.slice(0, 4);
            for (let i = 0; i < imagesToSend.length; i++) {
                const imgUrl = imagesToSend[i];
                await sock.sendMessage(chatId, { image: { url: imgUrl }, caption: `🖼️ *Google Image ${i + 1}*` }, { quoted: message });
                await new Promise(resolve => setTimeout(resolve, 1000)); // 1 second delay
            }
        }
        catch (error) {
            console.error('GImage plugin error:', error);
            if (error.code === 'ECONNABORTED') {
                await sock.sendMessage(chatId, { text: '❌ Request timed out. The API may be slow or unreachable.' }, { quoted: message });
            }
            else {
                await sock.sendMessage(chatId, { text: '❌ Failed to fetch Google images.' }, { quoted: message });
            }
        }
    }
};
