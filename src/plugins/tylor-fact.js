"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const axios_1 = __importDefault(require("axios"));
exports.default = { command: 'fact', aliases: ['randomfact', 'uselessfact'], category: 'fun', description: 'Get a random interesting fact', usage: '.fact', async handler(sock, message, args, context) {
        const chatId = context.chatId || message.key.remoteJid;
        try {
            const r = await axios_1.default.get('https://uselessfacts.jsph.pl/api/v2/facts/random?language=en', { timeout: 8000 });
            await sock.sendMessage(chatId, { text: r.data.text }, { quoted: message });
        }
        catch (e) {
            console.error('Error fetching fact:', e);
            const facts=['Honey never spoils. Archaeologists found 3000-year-old honey in Egyptian tombs that is still edible.','Octopuses have three hearts.','Bananas are berries, but strawberries are not.','The Eiffel Tower grows taller in summer as the iron expands.','Sea otters hold hands while sleeping so they do not drift apart.']; await sock.sendMessage(chatId, { text: '💡 ' + facts[Math.floor(Math.random()*facts.length)] }, { quoted: message });
        }
    } };
