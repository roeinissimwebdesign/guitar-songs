/**
 * New songs for Roei to learn on guitar.
 *
 * Candidates come from Last.fm's public "similar tracks" pages — real data
 * about what people who listen to his songs also listen to. A language model
 * guessing what sounds alike gave him either campfire standards or artists he
 * had never heard of. Gemini's only job here is to drop the candidates that do
 * not work on an acoustic guitar; it never invents a song.
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const MODELS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite']

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36'

/** One round hands back a long stack, so he swipes for a while before waiting again. */
const WANTED = 25

type Entry = { title: string; artist: string; favorite?: boolean; plays?: number }
type Cand = { name: string; from: string }

// Last.fm writes accented letters in hrefs as HTML entities, so "Jos&eacute;"
// arrives instead of "José" and lands on the card exactly like that.
const ACC: Record<string, string> = {
  aacute: 'á', agrave: 'à', acirc: 'â', auml: 'ä', aring: 'å', atilde: 'ã',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë',
  iacute: 'í', igrave: 'ì', icirc: 'î', iuml: 'ï',
  oacute: 'ó', ograve: 'ò', ocirc: 'ô', ouml: 'ö', otilde: 'õ', oslash: 'ø',
  uacute: 'ú', ugrave: 'ù', ucirc: 'û', uuml: 'ü',
  ntilde: 'ñ', ccedil: 'ç', szlig: 'ß',
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ',
}

function unescapeHtml(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, name: string) => {
      const hit = ACC[name.toLowerCase()]
      if (!hit) return m
      return name[0] === name[0].toUpperCase() && /^[a-z]/i.test(name) ? hit.toUpperCase() : hit
    })
}

const nice = (s: string) => unescapeHtml(decodeURIComponent(s.replace(/\+/g, ' '))).trim()

async function similar(seed: Entry): Promise<Cand[]> {
  if (!seed.artist) return []
  const url = `https://www.last.fm/music/${encodeURIComponent(seed.artist)}/_/${encodeURIComponent(seed.title)}/+similar`
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en' } })
    if (!res.ok) return []
    const html = await res.text()
    const from = html.indexOf('track-similar-tracks')
    if (from === -1) return []
    const out: Cand[] = []
    for (const m of html.slice(from).matchAll(/href="\/music\/([^/"]+)\/_\/([^"?]+)"/g)) {
      const artist = nice(m[1])
      const title = nice(m[2])
      if (artist && title) out.push({ name: `${title} - ${artist}`, from: seed.title })
      if (out.length >= 20) break
    }
    return out
  } catch {
    return []
  }
}

/** Seeds are what he actually plays: favourites first, then a random spread. */
function seeds(library: Entry[]): Entry[] {
  const withArtist = library.filter((s) => s.artist)
  const loved = withArtist.filter((s) => s.favorite || (s.plays ?? 0) > 0)
  const rest = withArtist.filter((s) => !loved.includes(s)).sort(() => Math.random() - 0.5)
  return [...loved.slice(0, 1), ...rest].slice(0, 4)
}

const SYSTEM = `אתה מסנן רשימת שירים בשביל רועי, שמנגן גיטרה אקוסטית ושר.

הרשימה שאתה מקבל היא שירים אמיתיים שאנשים ששומעים את מה שהוא מנגן שומעים גם. אתה לא מוסיף שירים ולא ממציא שירים.

המשימה: להשאיר רק את השירים שאפשר לנגן ולשיר על גיטרה אקוסטית אחת, ולהחזיר עד ${WANTED} מהם.

מה זורקים: שירים אלקטרוניים, ראפ, שירים אינסטרומנטליים, ושירים שכל העניין בהם הוא הפקת אולפן או ליק של גיטרה חשמלית.

לכל שיר שנשאר: title הוא שם השיר בלבד בלי סוגריים של גרסה, artist הוא האמן, ו-why הוא משפט אחד קצר בעברית שאומר בגלל איזה שיר שלו הוא הגיע. ליד כל מועמד כתוב מאיזה שיר הוא בא.

החזר JSON בלבד:
{"suggestions":[{"title":"","artist":"","why":""}]}`

async function gemini(apiKey: string, text: string, seed: number): Promise<any> {
  let resp: Response | null = null
  for (const model of MODELS) {
    resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: SYSTEM }] },
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: {
            // Thinking tokens come out of this budget; too low and the JSON is cut mid-array.
            maxOutputTokens: 8192,
            temperature: 0.4,
            seed,
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                suggestions: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      title: { type: 'STRING' },
                      artist: { type: 'STRING' },
                      why: { type: 'STRING' },
                    },
                    required: ['title', 'artist', 'why'],
                  },
                },
              },
              required: ['suggestions'],
            },
            // Filtering is not a thinking job, and thinking is what made this slow.
            thinkingConfig: { thinkingLevel: 'low' },
          },
        }),
      },
    )
    if (resp.ok || ![404, 429, 503].includes(resp.status)) break
  }
  if (!resp || !resp.ok) throw new Error(`gemini ${resp ? resp.status : 'no-response'}`)

  const data = await resp.json()
  const raw = ((data.candidates?.[0]?.content?.parts ?? []) as Array<{ text?: string }>)
    .map((p) => p.text ?? '')
    .join('')
    .trim()
  const clean = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const start = clean.indexOf('{')
  return JSON.parse(start === -1 ? clean : clean.slice(start, clean.lastIndexOf('}') + 1))
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  const apiKey = Deno.env.get('GEMINI_API_KEY')
  if (!apiKey) return json({ error: 'חסר מפתח ג׳מיני בהגדרות של הפונקציה' }, 500)

  let body: { library?: Entry[]; avoid?: string[]; seed?: number }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'bad request' }, 400)
  }

  const library = (body.library ?? []).slice(0, 150)
  const avoid = (body.avoid ?? []).slice(0, 400)
  const seed = Number.isFinite(body.seed) ? Number(body.seed) : Math.floor(Math.random() * 1e9)

  const lists = await Promise.all(seeds(library).map(similar))
  const owned = new Set(avoid.map((a) => a.toLowerCase()))
  const seen = new Set<string>()
  const candidates: Cand[] = []
  for (const c of lists.flat()) {
    const key = c.name.toLowerCase()
    if (owned.has(key) || seen.has(key)) continue
    seen.add(key)
    candidates.push(c)
  }

  if (!candidates.length) return json({ suggestions: [], sourced: false })

  const prompt = candidates.map((c) => `${c.name}  [בא מ: ${c.from}]`).join('\n')

  try {
    const parsed = await gemini(apiKey, prompt, seed)
    const out = Array.isArray(parsed?.suggestions) ? parsed.suggestions.slice(0, WANTED) : []
    return json({ suggestions: out, sourced: true })
  } catch (err) {
    console.error('suggest', String(err))
    return json({ error: 'לא הצלחתי להביא הצעות, נסה שוב עוד רגע' }, 502)
  }
})
