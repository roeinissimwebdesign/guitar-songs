import { supabase } from './supabase'

/** One version of a song's chords on Ultimate Guitar. */
export type ChordHit = { title: string; artist: string; url: string; votes: number; rating: number }

export type ChordSheet = { chords: string; capo: string }

async function call<T>(body: Record<string, string>): Promise<T> {
  if (!supabase) throw new Error('אין חיבור לענן, אז אי אפשר לחפש אקורדים')
  const { data, error } = await supabase.functions.invoke('song-chords', { body })
  if (error) throw new Error('החיפוש לא הצליח. נסה שוב בעוד רגע')
  return data as T
}

export async function searchChords(title: string, artist: string): Promise<ChordHit[]> {
  const data = await call<{ results?: ChordHit[] }>({ action: 'search', title, artist })
  return data.results ?? []
}

export async function fetchChords(url: string): Promise<ChordSheet> {
  const data = await call<{ chords?: string; capo?: string; error?: string }>({ action: 'get', url })
  if (!data.chords) throw new Error('לא הצלחתי לקרוא את הגרסה הזאת. נסה גרסה אחרת')
  return { chords: data.chords, capo: data.capo ?? '' }
}
