# WhiteMD: iPhone menu and recovery update

## Install without losing your linked sessions

1. Stop the bot in Pterodactyl and download a private backup of your current `data/` folder and `.env`. Never share these: they contain login details.
2. Upload/extract this ZIP into `/home/container`, replacing the source files. Keep your existing `data/`, `.env` and custom settings. This ZIP contains no linked account or personal settings.
3. Use Node.js 22 (22.12 or newer). Use the supplied egg or configure the startup command to end with `node src/start.js`; do not launch `src/index.js`, `src/manager.js` or `src/telegram-manager.js` directly.
4. Keep `DATA_DIR=/home/container/data`. In Startup, keep your existing `BOT_MODE`: `telegram` for the Telegram pairing manager, `multi` for the web manager, or `single` for one WhatsApp bot. Existing Telegram setup behavior remains unchanged; provide the Telegram setup values through the panel if required.
5. Install dependencies using your panel's normal install process, then Start. Keep only one running copy of each WhatsApp session.

`npm start`, `npm run start:multi` and `npm run start:single` now all use supervision. The latter two select their own mode; they still preserve existing setup behavior.

## Menu commands

Use your configured prefix (examples below use `.`):

- `.menustyle iphone` or `.menustyle 4`: default photo menu with a category picker and Ping/Owner controls.
- `.menustyle`: choose among Buttons, List, Number replies, and iPhone.
- `.mode public` / `.mode private`: access only. iPhone appearance works with either and never grants new access.
- `.menu`: show the selected menu; reply with a category number to open it.
- `.menutext`: keep the standard text-menu fallback.

Only the existing authorized owner can change menu appearance. The saved choice survives a restart alongside public/private mode and the prefix. iPhone uses native WhatsApp interactive controls when available, with a photo/caption fallback. It does not change the WhatsApp application theme.

## Menu information

The iPhone menu shows owner, prefix, version, uptime and RAM. Other styles retain extended statistics.

The command count comes from the actual loaded menu commands and aliases, not the screenshot's example count. CPU and RAM describe the host information Node.js exposes (not necessarily a panel container's allocated limits). Uptime resets after a process restart.

Optional values in `MENU.js`: `plan` (empty means “Not configured”), `timezone` (default UTC), `mood` (default moon). A valid `TZ` environment value overrides the menu timezone. Existing owner/name values are preserved from your uploaded bot; screenshot example owner, plan and hardware values are not copied.

## Recovery and limits

- A crashed child is restarted automatically. Repeated startup failures back off instead of hammering the host.
- Unexpected exceptions and unhandled rejections in managers now exit for a clean supervised replacement rather than leaving a silent process running.
- Existing network reconnects and the offline watchdog remain enabled; valid auth is not deleted on ordinary disconnects.
- Settings writes are flushed before their atomic rename. Existing backup and crash-safe auth behavior remain intact.
- Intentional shutdown cancels recovery; if a child ignores the stop signal it is forcibly stopped after 15 seconds.

A JavaScript supervisor cannot restart itself after the entire container is killed, the panel is stopped, or the machine loses power. Enable automatic restart after a crash in your hosting setup where available. Keep a persistent data folder and backups across reinstalls. Revoked/logged-out WhatsApp sessions still require linking again, and network outages or WhatsApp restrictions cannot be guaranteed away.

## Checks

The delivered tests cover menu choices, real clock and host-stat calculations, invalid-timezone fallback, photo/category sending and fallback, saved style/access settings, cancellation, and a real child-process crash followed by a restart and response using preserved settings. No live WhatsApp account or Pterodactyl hosting account was connected during testing.
