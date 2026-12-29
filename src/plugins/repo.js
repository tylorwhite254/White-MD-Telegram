'use strict'

const { resolveRepo, formatRepo, fallbackText, getRepo } = require('../lib/repo-info')

// .repo / .source — live White MD GitHub repository details.
// (.github already exists as a GitHub user lookup, so it is not reused here.)
module.exports = {
  command: ['repo', 'source'],
  category: 'tools',
  description: 'show the White MD GitHub repo, forks, stars and details',

  async execute({ socket, message, jid }) {
    const target = resolveRepo()
    let text
    let avatar = ''
    try {
      const { repo, stale } = await getRepo(target)
      text = formatRepo(repo, { stale })
      avatar = repo.owner?.avatar_url || ''
    } catch (error) {
      text = fallbackText(target, error)
    }
    if (avatar) {
      const sent = await socket.sendMessage(jid, { image: { url: avatar }, caption: text }, { quoted: message })
        .catch(() => null)
      if (sent) return sent
    }
    return socket.sendMessage(jid, { text }, { quoted: message })
  }
}
