"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const axios_1 = __importDefault(require("axios"));
exports.default = {
    command: 'quote2',
    aliases: ['quotes2', 'randomquote'],
    category: 'quotes',
    description: 'Get a random inspirational quote',
    usage: '.quote2',
    async handler(sock, message, args, context) {
        const chatId = context.chatId || message.key.remoteJid;
        try {
            const res = await axios_1.default.get('https://zenquotes.io/api/random', { timeout: 8000 });
            const item = Array.isArray(res.data) ? res.data[0] : null;
            const quote = item ? `"${item.q}"\n— ${item.a}` : 'The best way to predict the future is to create it.';
            const replyText = `💬 *Random Quote*\n\n${quote}`;
            await sock.sendMessage(chatId, { text: replyText }, { quoted: message });
        }
        catch (err) {
            console.error('Quote plugin error:', err);
            await sock.sendMessage(chatId, { text: '💬 *Random Quote*\n\n"Whether you think you can or you think you cannot, you are right."\n— Henry Ford' }, { quoted: message });
        }
    }
};
