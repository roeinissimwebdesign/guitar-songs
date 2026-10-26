import { useState } from 'react'
import { fetchChords, searchChords, type ChordHit, type ChordSheet } from '../lib/webChords'
import { Search } from './icons'

/**
 * Finds a song's chords on Ultimate Guitar by its title and artist and hands
 * the picked version back. Versions are listed with their votes, because the
 * most played one is usually the one that sounds like the record.
 */
export function ChordFinder({
  title,
  artist,
  onPick,
}: {
  title: string
  artist: string
  onPick: (sheet: ChordSheet) => void
}) {
  const [hits, setHits] = useState<ChordHit[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  const search = async () => {
    if (!title.trim()) {
      setError('קודם צריך שם לשיר')
      return
    }
    setBusy('search')
    setError('')
    try {
      setHits(await searchChords(title.trim(), artist.trim()))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const pick = async (hit: ChordHit) => {
    setBusy(hit.url)
    setError('')
    try {
      onPick(await fetchChords(hit.url))
      setHits(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={search}
        disabled={busy !== null}
        className="flex w-full items-center justify-center gap-2 rounded-full border border-line/70 bg-ink-2 px-5 py-2.5 text-sm text-cream/85 transition active:scale-[0.98] disabled:opacity-60"
      >
        <Search className="size-4" />
        {busy === 'search' ? 'מחפש...' : 'מציאת אקורדים באינטרנט'}
      </button>

      {error && <p className="text-center text-sm text-red-300/90">{error}</p>}

      {hits && hits.length === 0 && (
        <p className="text-center text-sm text-muted">לא מצאתי אקורדים לשיר הזה. אפשר לבדוק שהשם והאמן כתובים נכון.</p>
      )}

      {hits && hits.length > 0 && (
        <ul className="overflow-hidden rounded-2xl border border-line/60 bg-ink-2">
          {hits.map((hit, index) => (
            <li key={hit.url} className={index ? 'border-t border-line/40' : ''}>
              <button
                type="button"
                onClick={() => pick(hit)}
                disabled={busy !== null}
                className="flex w-full items-center gap-3 px-4 py-3 text-start disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  <bdi dir="auto" className="block truncate text-sm text-cream/90">
                    {hit.title}
                  </bdi>
                  <bdi dir="auto" className="block truncate text-xs text-muted">
                    {hit.artist}
                  </bdi>
                </span>
                <span className="shrink-0 text-xs text-muted">
                  {busy === hit.url ? 'טוען...' : hit.votes ? `★ ${hit.rating} · ${hit.votes} דירוגים` : 'גרסה חדשה'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
