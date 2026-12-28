// ===================== TELEGRAM SETUP =====================
// Fill these in, save, and restart the server. That's all.
// (Values set in the Pterodactyl Startup tab or .env take priority over this file.)
module.exports = {
  // Turns on Telegram pairing mode. Leave as 'telegram'.
  BOT_MODE: 'telegram',

  // Token from @BotFather, looks like 123456789:AAH...
  TELEGRAM_BOT_TOKEN: 'PUT_YOUR_BOTFATHER_TOKEN_HERE',

  // Your Telegram user id from @userinfobot. Several admins: '111111111,222222222'
  TELEGRAM_ADMIN_IDS: 'PUT_YOUR_TELEGRAM_USER_ID_HERE',

  // Optional: how many WhatsApp numbers each member may pair.
  TELEGRAM_MAX_PER_USER: '1'
}
// Remember: open your bot in Telegram and press /start before starting the server.
