# Pterodactyl stability update

## What changed

- A separate supervisor checks the main bot's heartbeat every 10 seconds. After a 3-minute startup grace period, 90 seconds without a heartbeat triggers a restart. If the bot ignores the graceful stop, it is force-stopped after 8 seconds. Network outages alone do not stop heartbeats.
- Rapid crashes use increasing retry delays, capped at 30 seconds, instead of continuously restarting every half-second.
- The web multi-session manager now force-stops frozen children after a graceful stop fails, and avoids overlapping health checks. Telegram mode already has child health checks and force-stop recovery.
- The existing reconnect, session persistence, and intentional-shutdown behavior remain in place.
- Default menus rotate through four photos downloaded from the URLs in your screenshot. Fallback and quoted-menu pictures also use your first supplied photo, so old menu artwork does not reappear.

## Update your existing Pterodactyl server

1. Stop the bot in Console.
2. Download a backup of your current `data` folder and configuration before updating. Do not share these files: they contain linked-device sessions and credentials.
3. Upload this ZIP in Files and unarchive it in `/home/container`. `package.json`, `MENU.js`, and `src` must sit directly there, not inside an extra folder.
4. Replace the supplied source files and assets, but KEEP your existing `data` folder, `.env`, and privately configured `telegram.config.js`. The ZIP contains a template `telegram.config.js`: do not overwrite your configured copy. If your panel's unarchive overwrites existing files automatically, remove that template entry before extraction or restore your configured copy from the backup.
5. In Startup select Node.js 22. Start with `node src/start.js` (not `src/index.js`, `src/manager.js`, or `src/telegram-manager.js` directly); direct launch bypasses the main supervisor.
6. Keep `DATA_DIR=/home/container/data`. Keep `WHITEMD_NO_SUPERVISOR` unset or `0`; do not set `WHITEMD_SUPERVISED` yourself.
7. Keep your current bot mode. For Telegram pairing use `BOT_MODE=telegram`, and retain your Telegram token and admin IDs in the private Startup settings. The existing first-run console setup is still available.
8. Start the bot and look for `WHITE_MD_READY` and the WhatsApp connected message. Pair only if no valid saved session exists.
9. Send your usual menu command four times to see all four photos. If an old custom photo or URL still overrides the defaults, send `.setmenuimage clear` as the bot owner, then `.menu` (replace `.` with your configured prefix).

For a clean server with no installed dependencies, the supplied egg installs dependencies before launching. Existing servers can run `npm ci --omit=dev --no-audit --no-fund` from their installation/startup command if dependencies need reinstalling. This update does not change dependency versions.

## Photos

Bundled in this order, without needing Catbox on each menu request:

1. https://files.catbox.moe/mwhmtj.jpg
2. https://files.catbox.moe/qzf6vw.jpeg
3. https://files.catbox.moe/ep9vkw.jpeg
4. https://files.catbox.moe/oaydld.jpeg

The fifth URL, https://files.catbox.moe/qy7bq5.jpeg, returned an empty response during repeated checks. It is not used as a broken menu image. Once you have a working photo, save it as `assets/menu-5.jpeg` and add `menu-5.jpeg` to `menuLocalMedia` in `MENU.js`. The menu now supports numbered photos beyond the original three.

## Uptime limits and live checks

No code can guarantee uninterrupted uptime when the hosting server is powered off, suspended, out of memory, offline, or WhatsApp revokes the linked device. Do not run the same WhatsApp session on two servers. The supervisor can recover a child crash or freeze, but cannot recover if Wings or the host kills the entire container. Your host must keep the server running and enable automatic crash restart. Preserve the data directory and allow enough RAM for the manager and all linked numbers; reduce simultaneous sessions if the panel reports an out-of-memory kill.

After updating, verify `.ping`, menu rotation, and a normal panel restart using your real linked account. Confirm it reconnects without re-pairing. If it still goes offline, provide only the error lines from Console around the failure and the panel memory limit. Redact tokens, QR codes, pairing codes, and session contents.

## Verification

The supplied test suite covers session recovery, reconnect behavior, menu rotation, an actual child crash, and an actual deliberately frozen process killed by the separate supervisor. Run `npm test` to repeat the checks. No live Pterodactyl or WhatsApp account was available for verification during preparation of this ZIP.
