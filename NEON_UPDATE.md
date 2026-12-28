# White MD neon update

Use Node.js 22. Install dependencies with `npm ci`, then run `npm start`.

The startup credential questions are neon green; instructions and the heading are cyan. Prompts end with a newline so line-buffered hosting consoles can display them before you type. The bot does not echo your token. Your hosting panel may still display commands you enter, so keep its console private.

On first startup, the console asks for your Telegram bot token from @BotFather and your numeric Telegram admin ID. Enter credentials in your hosting console, not in chat. Existing saved values are reused. Setup is stored privately in `DATA_DIR/telegram-setup.json`; keep that folder on a persistent disk. Never share that file.

After configuration the console prints the supplied cyan/red artwork. This confirms configuration, not a successful Telegram or WhatsApp connection. Terminals need ANSI true-colour support; `NO_COLOR=1` disables colour. Terminal output cannot reproduce HTML glow effects.

The iPhone-style menu remains the default with a photo, information tree, category picker, Ping and Owner buttons, plus the existing quote strip. WhatsApp decides how native cards render on each client. Unsupported interactive messages fall back to a photo and typed command choices; fabricated verification is not proof of an official WhatsApp account.

Live games: `.games` opens Blackjack, Hangman and Rock Paper Scissors without requiring the optional downloads service. `.games downloads` opens the existing legal download catalogue; `.game <id>` remains unchanged. Prefixes follow your bot configuration.

Blackjack: `.blackjack` or `.bj`, then choose a virtual bet and Deal. During a hand use Hit, Stand or Double down. Each action sends an updated green table picture with native controls; if the host cannot render pictures, the text table and choices remain available. Coins have no cash value. Existing per-player hands remain in memory and reset when the bot restarts.

Keep your existing hosting settings, saved sessions and optional provider keys. Do not replace your private data folder with files from this archive. This ZIP contains source only, no credentials or installed dependencies.

Local tests cover configuration order and credential secrecy, colour output, dealer-card concealment, PNG rendering, game menu choices, menu fallback and blackjack rules. Live delivery to Telegram/WhatsApp still requires your own token and paired account and was not exercised here.
