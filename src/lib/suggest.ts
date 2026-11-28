import { supabase } from './supabase'
import { normalize } from './text'
import type { Song } from './types'
import type { Taste } from './spotify'

export type Suggestion = {
  key: string
  title: string
  artist: string
  /** One line, in Hebrew, on why this one follows from what he already plays. */
  why: string
}

const K = { dismissed: 'gs.sg.dismissed' }

export const keyOf = (title: string, artist: string) => normalize(`${title} ${artist}`)

function readDismissed(): string[] {
  try {
    return JSON.parse(localStorage.getItem(K.dismissed) ?? '[]') as string[]
  } catch {
    return []
  }
}

/** A rejected suggestion never comes back. The list is capped so it can't grow forever. */
export function dismiss(suggestion: Suggestion) {
  const next = [...new Set([...readDismissed(), suggestion.key])].slice(-500)
  localStorage.setItem(K.dismissed, JSON.stringify(next))
}

export function clearDismissed() {
  localStorage.removeItem(K.dismissed)
}

/** Titles only, so the model knows what not to offer without being handed the whole library twice. */
function avoidList(songs: Song[], onScreen: string[]): string[] {
  const owned = songs.map((s) => (s.artist ? `${s.title} - ${s.artist}` : s.title))
  return [...owned, ...readDismissed(), ...onScreen].slice(-400)
}

function library(songs: Song[]) {
  // Favourites and the ones he actually plays carry the signal; the rest is noise.
  const ranked = [...songs].sort(
    (a, b) => Number(b.favorite) - Number(a.favorite) || (b.play_count ?? 0) - (a.play_count ?? 0),
  )
  return ranked.slice(0, 120).map((s) => ({
    title: s.title,
    artist: s.artist,
    favorite: s.favorite,
    plays: s.play_count ?? 0,
  }))
}

/**
 * `onScreen` is the batch still waiting in the stack. It has to go into the
 * avoid list too, or topping up mid-swipe hands back the cards he is looking at.
 */
export async function fetchSuggestions(
  songs: Song[],
  taste: Taste | null,
  onScreen: Suggestion[] = [],
): Promise<Suggestion[]> {
  if (!supabase) throw new Error('אין חיבור לענן, אז אי אפשר לבקש הצעות')

  const { data, error } = await supabase.functions.invoke('song-suggestions', {
    // A fresh seed every press, so the same library does not return the same five.
    body: {
      library: library(songs),
      taste,
      avoid: avoidList(songs, onScreen.map((s) => (s.artist ? `${s.title} - ${s.artist}` : s.title))),
      seed: Math.floor(Math.random() * 1e9),
    },
  })
  if (error) throw new Error(error.message || 'לא הצלחתי להביא הצעות')

  const raw = Array.isArray(data?.suggestions) ? data.suggestions : []
  const known = new Set([
    ...songs.map((s) => keyOf(s.title, s.artist)),
    ...readDismissed(),
    ...onScreen.map((s) => s.key),
  ])

  const out: Suggestion[] = []
  for (const item of raw) {
    // Last.fm carries release-version suffixes into the title — "(Mono Mix)",
    // "(2009 Remaster)". They are noise on a card and noise in the song list.
    const title = String(item?.title ?? '')
      .replace(/\s*[([][^)\]]*(mix|remaster\w*|version|edit|mono|stereo|live|demo)[^)\]]*[)\]]/gi, '')
      .trim()
    const artist = String(item?.artist ?? '').trim()
    if (!title) continue
    const key = keyOf(title, artist)
    // The model is told what to skip, but it is still the one holding the pen.
    if (known.has(key)) continue
    known.add(key)
    out.push({
      key,
      title,
      artist,
      why: String(item?.why ?? '').trim(),
    })
  }
  return out
}
