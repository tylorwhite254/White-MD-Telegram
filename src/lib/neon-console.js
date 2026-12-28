'use strict'
const TITLE = "\n⠀⢀⠀⢀⠀⢀⠀⢸⠀⠀⡀⠀⠄⠀⠀⡀⠀⠀⢀⠀⠀⢀⠀⠀⠀⢀⠀⠀⠀⢀⠀\n⠀⠘⡆⢸⠀⢸⠀⢸⠀⢀⡇⠀⡇⠀⢰⠓⡆⠀⢺⠀⠀⡇⡇⠀⠀⢸⠀⡇⠀⢸⠀\n⠀⠀⠘⠼⠀⠸⣤⠼⠀⠘⠃⠀⠃⠀⠘⠤⠃⠀⠘⠤⠀⠧⠃⠀⠀⠘⠀⠇⠀⠸⠀\n  "
const ART = "\n\n⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⡀⠀⠀⠀⠀⠀⠀⠀⠀⢀\n⠀⠀⠀⠀⠀⠀⠀⠀⣀⣴⠊⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠑⣦⣀\n⠀⠀⠀⠀⠀⠀⢀⣴⡟⠁⠀⠀⣠⠂⠀⠀⠀⠀⠐⣄⠀⠀⠈⢻⣦⡀\n⠀⠀⠀⠀⠀⣰⣿⠏⠀⠀⢀⣾⠃⠀⠀⠀⠀⠀⠀⠘⣷⡀⠀⠀⠹⣿⣆\n⠀⠀⠀⠀⣰⣿⠏⠀⠀⠀⣾⡏⠀⠀⠀⠀⠀⠀⠀⠀⢹⣷⠀⠀⠀⠹⣿⣆\n⠀⠀⠀⢰⣿⣿⡶⠶⠟⠛⠺⠷⠤⣄⣀⣧⣼⣀⣠⠤⠾⠗⠛⠻⠶⢶⣿⣿⡆\n⠀⠀⠀⠀⣀⣤⣶⠿⠛⠛⣻⣿⠿⠛⣫⠟⠻⣝⠛⠿⣿⣟⠛⠛⠿⣶⣤⣀\n⠀⠀⠰⣿⣿⠋⠁⠀⠀⣴⡿⠁⠀⠐⣯⠀⠀⣽⠂⠀⠈⢿⣦⠀⠀⠈⠙⣿⣿⠆\n⠀⠀⠀⣿⣿⠀⠀⠀⠈⣿⡇⠀⠀⠀⠘⢦⡴⠃⠀⠀⠀⢸⣿⠁⠀⠀⠀⣿⣿\n⠀⠀⠀⢹⣿⡆⠀⠀⠀⢿⡇⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢸⡿⠀⠀⠀⢰⣿⡏\n⠀⠀⠀⠈⢿⣧⡀⠀⠀⠘⣇⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣸⠃⠀⠀⢀⣼⡿⠁\n⠀⠀⠀⠀⠀⠹⣷⡀⠀⠀⠘⠆⠀⠀⠀⠀⠀⠀⠀⠀⠰⠃⠀⠀⢀⣾⠏\n⠀⠀⠀⠀⠀⠀⠘⢷⡀⠀⠀⠈⠄⠀⠀⠀⠀⠀⠀⠠⠁⠀⠀⢀⡾⠃\n⠀⠀⠀⠀⠀⠀⠀⠀⠙⠢⡀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢀⠔⠋\n⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠁\n  "
function neon(text, rgb, env = process.env) {
  return env.NO_COLOR !== undefined ? text : `\x1b[1;38;2;${rgb}m${text}\x1b[0m`
}
function configuredBanner(env = process.env) {
  return '\n' + neon(TITLE, '0;243;255', env) + neon(ART, '255;30;66', env) +
    neon('WHITE MD · CONFIGURATION COMPLETE', '0;243;255', env) +
    '\nToken and admin IDs configured. Starting the selected bot mode…\n' +
    'Telegram /start is available after sign-in; WhatsApp pairing is still required.\n'
}
module.exports = { neon, configuredBanner, TITLE, ART }
