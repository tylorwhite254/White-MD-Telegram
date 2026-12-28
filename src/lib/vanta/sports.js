const config = require('./config')

const LEAGUES = {
    epl:        { code: 'PL',  name: 'Premier League', aliases: ['pl','prem','premierleague'] },
    laliga:     { code: 'PD',  name: 'La Liga', aliases: ['liga'] },
    bundesliga: { code: 'BL1', name: 'Bundesliga', aliases: ['bundes'] },
    seriea:     { code: 'SA',  name: 'Serie A', aliases: ['serie'] },
    ligue1:     { code: 'FL1', name: 'Ligue 1', aliases: ['ligue'] },
    cl:         { code: 'CL',  name: 'Champions League', aliases: ['champions','championsleague'] },
    efl:        { code: 'ELC', name: 'EFL Championship', aliases: ['championship'] },
    el:         { code: 'EL',  name: 'Europa League', aliases: ['europa','europaleague'] },
    wc:         { code: 'WC',  name: 'World Cup', aliases: ['worldcup'] },
}


const SPORTS_TYPES = ['matches', 'standings', 'scorers', 'upcoming']
const TYPE_ALIASES = { results: 'matches', result: 'matches', table: 'standings', top: 'scorers', next: 'upcoming', fixtures: 'upcoming' }

// Generated from the same league/type definitions used by the fetcher.
// This prevents handler.js/menu.js from drifting out of sync when a league
// or alias is added later.
function getSportsCommands() {
    const out = new Set(['sports', 'sport', 'wrestlingevents', 'wwenews', 'wweschedule'])
    for (const [key, meta] of Object.entries(LEAGUES)) {
        for (const name of [key, ...(meta.aliases || [])]) {
            out.add(name)
            for (const type of SPORTS_TYPES) out.add(name + type)
            for (const alias of Object.keys(TYPE_ALIASES)) out.add(name + alias)
        }
    }
    return out
}

function resolveSportsCommand(cmd) {
    const raw = String(cmd || '').toLowerCase().trim()
    if (raw === 'sports' || raw === 'sport') return { help: true }
    for (const [key, meta] of Object.entries(LEAGUES)) {
        const names = [key, ...(meta.aliases || [])].sort((a, b) => b.length - a.length)
        for (const name of names) {
            if (!raw.startsWith(name)) continue
            const suffix = raw.slice(name.length)
            const type = suffix ? (TYPE_ALIASES[suffix] || suffix) : 'matches'
            if (SPORTS_TYPES.includes(type)) return { league: key, type }
        }
    }
    return null
}

// Savage's /sports/*-matches endpoints, confirmed directly from their docs:
// Premier League matches live at the bare "/sports/matches" (no "epl-"
// prefix — that was the earlier wrong assumption that broke .eplmatches),
// while other leagues get their own "<league>-matches" path, e.g.
// "/sports/bundesliga-matches" (added below, wasn't wired in at all before —
// that's why .bundesliga said "Unknown sports command").
const SAVAGE_LEAGUES = { epl: 'matches', laliga: 'laliga-matches', bundesliga: 'bundesliga-matches' }
const SAVAGE_STANDINGS_LEAGUES = { epl: 'epl-standings' }
const SAVAGE_SCORERS_LEAGUES = { epl: 'epl-scorers' }

// ESPN's public scoreboard JSON — no API key, ever, for anyone. Not
// officially documented, but it's the same endpoint ESPN's own site/app
// calls, and it's been stable and free for years, which is exactly what a
// "the free fallback token keeps expiring" problem needs: one link in the
// chain that structurally can't expire. Used as the fallback for
// matches/upcoming before football-data.org, so a dead token there no
// longer takes results down completely.
const ESPN_SLUGS = {
    epl: 'eng.1', laliga: 'esp.1', bundesliga: 'ger.1', seriea: 'ita.1',
    ligue1: 'fra.1', cl: 'uefa.champions', efl: 'eng.2', el: 'uefa.europa', wc: 'fifa.world',
}

function isoDate(d) { return d.toISOString().slice(0, 10) }
function addDays(base, n) { const d = new Date(base); d.setDate(d.getDate() + n); return d }

// Auto-computed date window for a match query — this is what "the same
// flow of fetching" from the Savage docs example needs, just with a real
// rolling window instead of a hardcoded month. Results look back 14 days;
// upcoming looks forward 30 days.
function dateWindow(type) {
    const today = new Date()
    if (type === 'upcoming') return { dateFrom: isoDate(today), dateTo: isoDate(addDays(today, 30)), status: 'SCHEDULED' }
    return { dateFrom: isoDate(addDays(today, -14)), dateTo: isoDate(today), status: 'FINISHED' }
}

async function savageFetch(endpoint, params = {}) {
    const url = new URL(`/sports/${endpoint}`, config.savageApiBase)
    for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v)
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    const data = await res.json()
    if (!res.ok || data?.error) throw new Error(data?.error || `Savage sports HTTP ${res.status}`)
    return data
}

// Normalizes ESPN's event shape into the exact same {matches:[...]} shape
// football-data.org uses, so the existing parseResults/parseUpcoming below
// work unchanged regardless of which source the data came from.
function espnToFbShape(events) {
    return (events || []).map(e => {
        const comp = e.competitions?.[0]
        const home = comp?.competitors?.find(c => c.homeAway === 'home')
        const away = comp?.competitors?.find(c => c.homeAway === 'away')
        if (!home || !away) return null
        return {
            utcDate: e.date,
            homeTeam: { shortName: home.team?.shortDisplayName || home.team?.displayName, name: home.team?.displayName },
            awayTeam: { shortName: away.team?.shortDisplayName || away.team?.displayName, name: away.team?.displayName },
            score: { fullTime: { home: home.score ?? '?', away: away.score ?? '?' } },
        }
    }).filter(Boolean)
}

async function espnFetch(slug) {
    const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard`, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) throw new Error(`ESPN HTTP ${res.status}`)
    const data = await res.json()
    return { matches: espnToFbShape(data.events) }
}

// ── Shared parsers — same shape whether the JSON came from Savage or
// straight from football-data.org, since Savage mirrors that shape exactly.

function parseStandings(data) {
    const table = data.standings?.[0]?.table?.slice(0, 10)
    if (!table?.length) return null
    return table.map(t => `┃ ${String(t.position).padStart(2)}. ${t.team.shortName || t.team.name} — *${t.points}pts* (${t.won}W ${t.draw}D ${t.lost}L)`).join('\n')
}

function parseResults(data) {
    const matches = [...(data.matches || [])].filter(m => m?.utcDate).sort((a,b) => new Date(b.utcDate) - new Date(a.utcDate)).slice(0, 8)
    if (!matches?.length) return null
    return matches.map(m => {
        const h = m.score?.fullTime?.home ?? '?'
        const a = m.score?.fullTime?.away ?? '?'
        return `┃ ${m.homeTeam.shortName || m.homeTeam.name} *${h}-${a}* ${m.awayTeam.shortName || m.awayTeam.name}`
    }).join('\n')
}

function parseUpcoming(data) {
    const matches = [...(data.matches || [])].filter(m => m?.utcDate).sort((a,b) => new Date(a.utcDate) - new Date(b.utcDate)).slice(0, 8)
    if (!matches?.length) return null
    return matches.map(m => {
        const d = new Date(m.utcDate).toLocaleDateString('en-KE', { timeZone: 'Africa/Nairobi', day: '2-digit', month: 'short' })
        const t = new Date(m.utcDate).toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' })
        return `┃ ${m.homeTeam.shortName || m.homeTeam.name} vs ${m.awayTeam.shortName || m.awayTeam.name} — *${d} ${t}*`
    }).join('\n')
}

function parseScorers(data) {
    const scorers = data.scorers?.slice(0, 10)
    if (!scorers?.length) return null
    return scorers.map((s, i) => `┃ ${i + 1}. *${s.player.name}* (${s.team.shortName || s.team.name}) — ${s.goals} ⚽`).join('\n')
}

// Tries Savage first (when this league/type is covered by it), falls back
// to football-data.org directly on any failure or unexpected shape — so a
// Savage outage or an undocumented response change never surfaces as an
// error to the user as long as the fallback still works.
// ESPN's standings endpoint has a messier, less-documented shape than the
// scoreboard one, so this is deliberately defensive: if any expected field
// comes back missing/undefined, it returns null instead of a broken-looking
// row. fetchAndParse treats a null result as "try the next source," so a
// wrong guess about the shape safely falls through to football-data.org
// instead of showing garbage.
async function espnStandingsFetch(slug) {
    const res = await fetch(`https://site.api.espn.com/apis/v2/sports/soccer/${slug}/standings`, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) throw new Error(`ESPN HTTP ${res.status}`)
    return res.json()
}

function parseEspnStandings(data) {
    const entries = data?.children?.[0]?.standings?.entries || data?.standings?.[0]?.entries
    if (!entries?.length) return null
    const statVal = (entry, name) => entry.stats?.find(s => s.name === name || s.abbreviation === name)?.value
    const rows = entries.slice(0, 10).map((e, i) => {
        const team = e.team?.shortDisplayName || e.team?.displayName
        const pts = statVal(e, 'points')
        const w = statVal(e, 'wins')
        const d = statVal(e, 'ties') ?? statVal(e, 'draws')
        const l = statVal(e, 'losses')
        const rank = statVal(e, 'rank') ?? (i + 1)
        if (!team || pts === undefined) return null
        return `┃ ${String(rank).padStart(2)}. ${team} — *${pts}pts* (${w ?? '?'}W ${d ?? '?'}D ${l ?? '?'}L)`
    })
    return rows.every(Boolean) ? rows.join('\n') : null
}

// ── Primary source: ESPN's free public API (no key, can't expire).
// The scoreboard only accepts a single day, so results/upcoming fetch each day of the
// window in parallel and keep only finished (results) or not-yet-started (upcoming) games.
const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports/soccer'
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '')

async function espnJson(url) {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 WhiteMD' }, signal: AbortSignal.timeout(15000) })
    if (!res.ok) throw new Error(`ESPN HTTP ${res.status}`)
    return res.json()
}

async function espnMatches(slug, type) {
    const today = new Date()
    const days = []
    for (let i = 0; i < 15; i += 1) days.push(addDays(today, type === 'upcoming' ? i : -i))
    const pages = await Promise.allSettled(days.map((d) => espnJson(`${ESPN_SITE}/${slug}/scoreboard?dates=${ymd(d)}`)))
    const seen = new Set()
    const events = []
    for (const page of pages) {
        if (page.status !== 'fulfilled') continue
        for (const e of page.value.events || []) {
            if (seen.has(e.id)) continue
            seen.add(e.id)
            const state = e.status?.type?.state
            if (type === 'upcoming' ? state === 'pre' : e.status?.type?.completed) events.push(e)
        }
    }
    return { matches: espnToFbShape(events) }
}

async function espnScorers(slug) {
    const data = await espnJson(`https://site.web.api.espn.com/apis/site/v2/sports/soccer/${slug}/statistics`)
    const goals = (data.stats || []).find((s) => s.name === 'goalsLeaders')?.leaders || []
    if (!goals.length) return null
    return goals.slice(0, 10).map((l, i) => {
        const goalsNum = (String(l.displayValue || '').match(/Goals:\s*(\d+)/) || [])[1] ?? l.value ?? '?'
        const team = l.athlete?.team?.shortDisplayName || l.athlete?.team?.displayName || ''
        return `┃ ${i + 1}. *${l.athlete?.displayName || '?'}*${team ? ` (${team})` : ''} — ${goalsNum} ⚽`
    }).join('\n')
}

async function espnFirst(league, type) {
    const slug = ESPN_SLUGS[league]
    if (!slug) return null
    try {
        if (type === 'standings') return parseEspnStandings(await espnStandingsFetch(slug))
        if (type === 'scorers') return await espnScorers(slug)
        const data = await espnMatches(slug, type)
        return type === 'upcoming' ? parseUpcoming(data) : parseResults(data)
    } catch {
        return null
    }
}

// Backup: TheSportsDB public API (free shared key "123", no sign-up, no expiry).
const TSDB = 'https://www.thesportsdb.com/api/v1/json/123'
const TSDB_IDS = { epl: 4328, laliga: 4335, bundesliga: 4331, seriea: 4332, ligue1: 4334, cl: 4480, efl: 4329, el: 4481, wc: 4429 }

function tsdbSeason() {
    const d = new Date(); const y = d.getUTCFullYear()
    return d.getUTCMonth() >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`
}

function tsdbToFbShape(events) {
    return (events || []).filter(e => e?.strHomeTeam && e?.strAwayTeam).map(e => ({
        utcDate: e.strTimestamp ? e.strTimestamp + (e.strTimestamp.endsWith('Z') ? '' : 'Z') : `${e.dateEvent}T${e.strTime || '00:00:00'}Z`,
        homeTeam: { name: e.strHomeTeam }, awayTeam: { name: e.strAwayTeam },
        score: { fullTime: { home: e.intHomeScore ?? '?', away: e.intAwayScore ?? '?' } },
    }))
}

async function tsdbFetch(league, type) {
    const id = TSDB_IDS[league]
    if (!id) return null
    if (type === 'standings') {
        const data = await espnJson(`${TSDB}/lookuptable.php?l=${id}&s=${tsdbSeason()}`)
        const table = (data.table || []).slice(0, 10)
        if (!table.length) return null
        return table.map(t => `┃ ${String(t.intRank).padStart(2)}. ${t.strTeam} — *${t.intPoints}pts* (${t.intWin}W ${t.intDraw}D ${t.intLoss}L)`).join('\n')
    }
    if (type === 'scorers') return null
    const ep = type === 'upcoming' ? 'eventsnextleague' : 'eventspastleague'
    const data = await espnJson(`${TSDB}/${ep}.php?id=${id}`)
    const shaped = { matches: tsdbToFbShape(data.events) }
    return type === 'upcoming' ? parseUpcoming(shaped) : parseResults(shaped)
}

// ESPN first (full data), TheSportsDB as backup. Both are public and need no token.
async function fetchAndParse(league, code, type) {
    const primary = await espnFirst(league, type)
    if (primary) return primary
    try { return await tsdbFetch(league, type) } catch { return null }
}

async function handleSports(sock, from, cmd, msg, extra) {
    // WWE/Wrestling
    if (['wrestlingevents','wwenews','wweschedule'].includes(cmd)) {
        return sock.sendMessage(from, {
            text: `🤼 *WWE Events*\n\nLatest events: https://www.wwe.com/events\nLatest news: https://www.wwe.com/inside_wwe/news`
        }, { quoted: msg })
    }

    const resolved = resolveSportsCommand(cmd)
    if (resolved?.help) {
        const lines = Object.entries(LEAGUES).map(([key, meta]) =>
            `┃ ⚽ *${meta.name}* — .${key}, .${key}matches, .${key}standings, .${key}scorers, .${key}upcoming`
        )
        return sock.sendMessage(from, { text: `┏━━❐⚽ SPORTS-CMD ✧\n${lines.join('\n')}\n┃ 💡 Short aliases and .<league> alone are supported.\n┗━━━━━━━━━━━━━━━━━━` }, { quoted: msg })
    }
    if (!resolved) return sock.sendMessage(from, { text: `❌ Unknown sports command.\n\nTry *.sports* to see valid sports commands.` }, { quoted: msg })

    // ".bundesliga standings" (two words) used to silently ignore "standings"
    // and default to matches, because only the first word ever reached this
    // function — the natural, human way of typing this ("<league> <type>",
    // with a space) never actually worked, only the concatenated form
    // (".bundesligastandings") did. Now a trailing word overrides the type,
    // whichever style someone types.
    if (resolved.league && extra) {
        const word = extra.trim().toLowerCase().split(/\s+/)[0]
        const type = TYPE_ALIASES[word] || word
        if (SPORTS_TYPES.includes(type)) resolved.type = type
    }

    const { league, type } = resolved

    const { code, name } = LEAGUES[league]
    const wait = await sock.sendMessage(from, { text: `⏳ Fetching *${name}* ${type}...` }, { quoted: msg })

    try {
        const body = await fetchAndParse(league, code, type)
        if (!body) throw new Error('No data')

        const titles = {
            standings: `🏆 ${name} STANDINGS`,
            matches:   `⚽ ${name} RESULTS`,
            upcoming:  `📅 ${name} UPCOMING`,
            scorers:   `⚽ ${name} TOP SCORERS`,
        }
        const text = `┏▣ ◈ *${titles[type] || `${name} ${type.toUpperCase()}`}* ◈\n${body}\n┗▣`

        try { await sock.sendMessage(from, { delete: wait.key }) } catch {}
        await sock.sendMessage(from, { text }, { quoted: msg })

    } catch (err) {
        try { await sock.sendMessage(from, { delete: wait.key }) } catch {}
        await sock.sendMessage(from, {
            text: `❌ *${name} ${type} unavailable*\n\n💡 No data right now from ESPN or TheSportsDB. Try again shortly.`
        }, { quoted: msg })
    }
}

module.exports = { handleSports, getSportsCommands, resolveSportsCommand }
