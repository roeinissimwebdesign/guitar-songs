/**
 * Chords from the web for a song in the library.
 *
 * Ultimate Guitar's public pages, no key. "search" lists versions to choose
 * from, "get" turns one page into the plain chords-over-lyrics text the play
 * screen already knows how to draw. Only that host is fetched, so the function
 * can't be used as an open proxy.
 *
 * Tab4U, Nagnu and Negina were tried for Hebrew songs (26.10.2026): Tab4U and
 * Nagnu answer cloud servers with an empty page or a Cloudflare challenge, and
 * Negina locks the chords for guests. Ultimate Guitar carries part of the
 * Hebrew catalogue too.
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

type Hit = { title: string; artist: string; url: string; votes: number; rating: number }

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/["'`׳״]/g, '').trim()

function decode(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&([a-z])(acute|grave|circ|uml|tilde|ring|cedil|slash);/gi, (m, l: string, mark: string) => {
      const mk = ({ acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', tilde: '\u0303', ring: '\u030A', cedil: '\u0327' } as Record<string, string>)[mark]
      return mk ? (l + mk).normalize('NFC') : l === 'o' || l === 'O' ? (l === 'o' ? 'ø' : 'Ø') : m
    })
}

async function page(url: string): Promise<{ status: number; body: string }> {
  const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en' }, redirect: 'follow' })
  return { status: res.status, body: await res.text() }
}

/** Ultimate Guitar keeps the whole page state as JSON in one attribute. */
function ugStore(body: string): any {
  const m = body.match(/class="js-store" data-content="([^"]*)"/)
  return m ? JSON.parse(decode(m[1])) : null
}

/** The right artist first, then the exact title, then the most voted version. */
function rank(hits: Hit[], title: string, artist: string): Hit[] {
  const a = norm(artist)
  const t = norm(title)
  const score = (h: Hit) =>
    (a && (norm(h.artist).includes(a) || a.includes(norm(h.artist))) ? 2 : 0) + (norm(h.title) === t ? 1 : 0)
  return hits.sort((x, y) => score(y) - score(x) || y.votes - x.votes).slice(0, 6)
}

async function searchUg(title: string, artist: string): Promise<Hit[]> {
  const run = async (q: string) => {
    const { body } = await page(`https://www.ultimate-guitar.com/search.php?value=${encodeURIComponent(q)}&search_type=title`)
    const results = ugStore(body)?.store?.page?.data?.results ?? []
    return (results as any[]).filter((r) => r.type === 'Chords' && r.tab_url)
  }
  let rows = artist ? await run(`${artist} ${title}`) : []
  if (!rows.length) rows = await run(title)
  return rank(rows
    .map((r) => ({
      title: r.song_name,
      artist: r.artist_name,
      url: r.tab_url,
      votes: r.votes ?? 0,
      rating: Math.round((r.rating ?? 0) * 10) / 10,
    })), title, artist)
}

function ugSheet(body: string) {
  const data = ugStore(body)?.store?.page?.data
  const content: string = data?.tab_view?.wiki_tab?.content ?? ''
  if (!content) return null
  const chords = content
    .replace(/\r\n?/g, '\n')
    .replace(/\[\/?(?:tab|ch)\]/g, '')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const capo = data?.tab_view?.meta?.capo
  return { chords, capo: capo ? String(capo) : '', title: data?.tab?.song_name ?? '', artist: data?.tab?.artist_name ?? '' }
}

const allowed = (url: string) => {
  const host = new URL(url).hostname
  return host === 'ultimate-guitar.com' || host.endsWith('.ultimate-guitar.com')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const input = await req.json()

    if (input.action === 'search') {
      const title = String(input.title ?? '').trim()
      const artist = String(input.artist ?? '').trim()
      if (!title) return json({ results: [] })
      return json({ results: await searchUg(title, artist) })
    }

    if (input.action === 'get') {
      const url = String(input.url ?? '')
      if (!allowed(url)) {
        return json({ error: 'unsupported' })
      }
      const { status, body } = await page(url)
      const sheet = status < 400 ? ugSheet(body) : null
      if (!sheet?.chords) return json({ error: 'not_found' })
      return json(sheet)
    }

    return json({ error: 'bad_action' }, 400)
  } catch (error) {
    return json({ error: String(error) }, 500)
  }
})
