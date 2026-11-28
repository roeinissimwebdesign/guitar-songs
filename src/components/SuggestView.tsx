import { useCallback, useEffect, useRef, useState } from 'react'
import type { Song } from '../lib/types'
import { emptySong } from '../lib/types'
import { saveSong } from '../lib/store'
import { fetchSuggestions, dismiss } from '../lib/suggest'
import type { Suggestion } from '../lib/suggest'
import { connect, handleRedirect, isConnected, spotifyEnabled, taste } from '../lib/spotify'
import { Bidi, Empty, PrimaryButton, Screen } from './ui'
import { Check, Close, Sparkles, SpotifyMark } from './icons'

const SWIPE = 90

/** Top up while he still has this many cards in hand, so the stack never empties. */
const REFILL_AT = 3

export function SuggestView({ songs }: { songs: Song[] }) {
  const [cards, setCards] = useState<Suggestion[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [linked, setLinked] = useState(isConnected())
  const [dx, setDx] = useState(0)
  const startX = useRef<number | null>(null)

  // The background top-up needs the batch as it is at call time, not as it was
  // when the effect closed over it.
  const held = useRef<Suggestion[]>([])
  held.current = cards
  const fetching = useRef(false)
  // Set when a top-up comes back with nothing new. Without it, a dry model and a
  // stack of two would spin requests forever.
  const dry = useRef(false)

  useEffect(() => {
    void handleRedirect().then((justConnected) => {
      if (justConnected) setLinked(true)
    })
  }, [])

  const load = useCallback(
    async (append: boolean) => {
      if (fetching.current) return
      fetching.current = true
      if (!append) {
        setBusy(true)
        setError('')
        dry.current = false
      }
      try {
        const listened = linked ? await taste().catch(() => null) : null
        const next = await fetchSuggestions(songs, listened, append ? held.current : [])
        if (append) {
          if (!next.length) dry.current = true
          setCards((list) => [...list, ...next])
        } else {
          if (!next.length) setError('לא חזרו הצעות חדשות. נסה שוב עוד רגע.')
          setCards(next)
        }
      } catch (err) {
        // A failed top-up stays silent — he is mid-swipe and the cards in his
        // hand still work. Only a failed first load is worth a message.
        if (!append) setError(err instanceof Error ? err.message : 'משהו נפל בדרך')
        else dry.current = true
      } finally {
        fetching.current = false
        setBusy(false)
      }
    },
    [linked, songs],
  )

  useEffect(() => {
    if (cards.length > 0 && cards.length <= REFILL_AT && !dry.current) void load(true)
  }, [cards.length, load])

  const card = cards[0]

  const accept = () => {
    if (!card) return
    saveSong(emptySong({ title: card.title, artist: card.artist }))
    setCards((list) => list.slice(1))
    setDx(0)
  }

  const reject = () => {
    if (!card) return
    dismiss(card)
    setCards((list) => list.slice(1))
    setDx(0)
  }

  const onEnd = () => {
    startX.current = null
    if (dx > SWIPE) accept()
    else if (dx < -SWIPE) reject()
    else setDx(0)
  }

  if (!card) {
    return (
      <Screen>
        <div className="flex flex-1 flex-col justify-center">
          <Empty
            title={busy ? 'רגע, חושב על זה' : 'שירים חדשים בסגנון שלך'}
            note={
              error ||
              (linked
                ? 'אני מסתכל על מה שאתה מנגן ועל מה שאתה שומע בספוטיפיי, ומציע שירים חדשים בלי סוף.'
                : 'אני מסתכל על מה שאתה כבר מנגן ומציע שירים חדשים בלי סוף. אפשר לחבר גם את ספוטיפיי, ואז ההצעות מדויקות יותר.')
            }
            action={busy ? undefined : <PrimaryButton onClick={() => void load(false)}>הצע לי שירים</PrimaryButton>}
          />
        </div>

        {spotifyEnabled && !linked && !busy && (
          <div className="shrink-0 px-7 pb-5">
            <button
              type="button"
              onClick={() => void connect()}
              className="flex w-full items-center justify-center gap-2.5 rounded-full border border-line/70 bg-ink-2 py-3.5 font-medium text-cream/85 transition active:scale-[0.98]"
            >
              <SpotifyMark className="size-5 text-[#1db954]" />
              חיבור לספוטיפיי
            </button>
          </div>
        )}
      </Screen>
    )
  }

  const tilt = Math.max(-12, Math.min(12, dx / 12))

  return (
    <Screen>
      <div className="flex flex-1 items-center justify-center px-7">
        <div
          key={card.key}
          onTouchStart={(event) => {
            startX.current = event.touches[0].clientX
          }}
          onTouchMove={(event) => {
            if (startX.current === null) return
            setDx(event.touches[0].clientX - startX.current)
          }}
          onTouchEnd={onEnd}
          style={{ transform: `translateX(${dx}px) rotate(${tilt}deg)` }}
          className={`w-full rounded-3xl border bg-ink-2 px-6 py-9 text-center ${
            dx > SWIPE ? 'border-ember/70' : dx < -SWIPE ? 'border-red-400/50' : 'border-line/70'
          } ${startX.current === null ? 'transition-transform' : ''}`}
        >
          {card.artist && (
            <Bidi className="mb-3 block text-sm font-medium tracking-wide text-ember/90">{card.artist}</Bidi>
          )}
          <Bidi className="block text-[2.2rem] leading-[1.1] font-bold text-cream">{card.title}</Bidi>
          {card.why && <p className="mt-5 text-sm leading-relaxed text-muted">{card.why}</p>}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-center gap-4 px-7 pb-5">
        <button
          type="button"
          onClick={reject}
          aria-label="לא בשבילי"
          className="grid size-14 place-items-center rounded-full border border-line/70 bg-ink-2 text-cream/70 transition active:scale-95"
        >
          <Close className="size-6" />
        </button>
        <button
          type="button"
          onClick={accept}
          aria-label="להוסיף לרשימה"
          className="grid size-16 place-items-center rounded-full bg-ember text-ink transition active:scale-95"
        >
          <Check className="size-7" />
        </button>
        <button
          type="button"
          onClick={() => void load(false)}
          aria-label="לרענן את ההצעות"
          disabled={busy}
          className="grid size-14 place-items-center rounded-full border border-line/70 bg-ink-2 text-cream/70 transition active:scale-95 disabled:opacity-40"
        >
          <Sparkles className="size-6" />
        </button>
      </div>
    </Screen>
  )
}
