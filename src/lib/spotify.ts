/**
 * Spotify, read-only, as a taste source — not as a recommender. Spotify closed
 * its "songs like this" endpoints to new apps in Nov 2024, so all we take from
 * it is what Roei actually listens to; the suggesting happens elsewhere.
 *
 * Login is PKCE, which is the flow built for apps with no server to hide a
 * secret in. Nothing here needs the app secret.
 */

const CLIENT_ID = import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined

export const spotifyEnabled = Boolean(CLIENT_ID)

const K = { verifier: 'gs.sp.verifier', token: 'gs.sp.token' }

const SCOPE = 'user-top-read user-read-recently-played'

type Token = { access_token: string; refresh_token: string; expires_at: number }

export type Taste = {
  /** "Title - Artist" strings, newest listening first. */
  recent: string[]
  topNow: string[]
  topAllTime: string[]
  artists: string[]
}

/**
 * Must match a redirect URI registered on the Spotify app, character for
 * character. In dev that means opening the app on 127.0.0.1 — Spotify stopped
 * accepting the word "localhost" and only takes the loopback address.
 */
function redirectUri(): string {
  return new URL(import.meta.env.BASE_URL, window.location.origin).href
}

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return b64url(new Uint8Array(digest))
}

function readToken(): Token | null {
  try {
    const raw = localStorage.getItem(K.token)
    return raw ? (JSON.parse(raw) as Token) : null
  } catch {
    return null
  }
}

function writeToken(data: any, fallbackRefresh?: string) {
  const token: Token = {
    access_token: data.access_token,
    refresh_token: data.refresh_token ?? fallbackRefresh ?? '',
    // A minute of slack, so a request never leaves with a token that expires mid-flight.
    expires_at: Date.now() + (Number(data.expires_in ?? 3600) - 60) * 1000,
  }
  localStorage.setItem(K.token, JSON.stringify(token))
  return token
}

export function isConnected(): boolean {
  return Boolean(readToken())
}

export function disconnect() {
  localStorage.removeItem(K.token)
}

export async function connect() {
  if (!CLIENT_ID) return
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(64)))
  localStorage.setItem(K.verifier, verifier)
  const url = new URL('https://accounts.spotify.com/authorize')
  url.search = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: await challengeFor(verifier),
    scope: SCOPE,
  }).toString()
  window.location.href = url.toString()
}

/**
 * Runs on every start. Spotify sends the user back with ?code= in the address;
 * we trade it for a token and wipe the address so a reload starts clean.
 * Returns true when a fresh connection just completed.
 */
export async function handleRedirect(): Promise<boolean> {
  const params = new URLSearchParams(window.location.search)
  const code = params.get('code')
  const verifier = localStorage.getItem(K.verifier)
  if (!code || !verifier || !CLIENT_ID) return false

  localStorage.removeItem(K.verifier)
  window.history.replaceState(null, '', window.location.pathname)

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(),
      code_verifier: verifier,
    }),
  })
  if (!res.ok) return false
  writeToken(await res.json())
  return true
}

async function accessToken(): Promise<string | null> {
  const token = readToken()
  if (!token) return null
  if (Date.now() < token.expires_at) return token.access_token
  if (!token.refresh_token || !CLIENT_ID) return null

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      grant_type: 'refresh_token',
      refresh_token: token.refresh_token,
    }),
  })
  if (!res.ok) {
    // The refresh token was revoked — treat it as signed out rather than
    // retrying forever against a door that is closed.
    disconnect()
    return null
  }
  return writeToken(await res.json(), token.refresh_token).access_token
}

async function api(path: string, token: string): Promise<any> {
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw new Error(`spotify ${res.status}`)
  return res.json()
}

const label = (track: any): string => {
  const artist = track?.artists?.[0]?.name ?? ''
  return artist ? `${track.name} - ${artist}` : String(track?.name ?? '')
}

const unique = (list: string[]): string[] => [...new Set(list.filter(Boolean))]

export async function taste(): Promise<Taste | null> {
  const token = await accessToken()
  if (!token) return null

  const [now, allTime, artists, recent] = await Promise.all([
    api('/me/top/tracks?limit=30&time_range=short_term', token),
    api('/me/top/tracks?limit=30&time_range=long_term', token),
    api('/me/top/artists?limit=20&time_range=medium_term', token),
    api('/me/player/recently_played?limit=40', token),
  ])

  return {
    topNow: unique((now?.items ?? []).map(label)),
    topAllTime: unique((allTime?.items ?? []).map(label)),
    artists: unique((artists?.items ?? []).map((a: any) => String(a?.name ?? ''))),
    recent: unique((recent?.items ?? []).map((item: any) => label(item?.track))),
  }
}
