import { cn } from '@/lib/utils'

export interface GameSideView {
  abbr: string
  /** Entries with this team. */
  count: number
  /** count as a share of both sides' entries, 0-100 (the bar). */
  share: number
  score: number | null
}

export interface GameCardView {
  id: string
  title: string
  /** gameStatusText: 'Q3 4:12', 'Sun 7:00 PM', … */
  status: string
  live: boolean
  upcoming: boolean
  /** Away first, as the scoreboard reads. */
  sides: [GameSideView, GameSideView]
}

/** The stamp-red live dot (DESIGN.md: stamp red marks live). */
export function LiveDot() {
  return <span aria-hidden="true" className="mr-1 inline-block size-2 rounded-full bg-stamp align-[1px]" />
}

const cardClass =
  'flex shrink-0 snap-start rounded-md border border-field bg-paper text-ink hover:bg-paper-shade ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ledger ' +
  'aria-pressed:border-ink aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-ink motion-safe:transition-colors'

/**
 * The games on now and next, side by side; the row scrolls sideways inside itself on a phone.
 * `N live now` shows every live game; a card shows that game alone.
 */
export function GameStrip({
  liveCount, cards, focusId, onFocus,
}: {
  liveCount: number
  cards: GameCardView[]
  focusId: string | null
  /** A card's id, or null for `N live now`. */
  onFocus: (gameId: string | null) => void
}) {
  return (
    <div className="relative flex snap-x snap-proximity gap-2 overflow-x-auto border-b border-rule px-4 pb-3.5 pt-3">
      <button
        type="button"
        aria-pressed={focusId === null}
        onClick={() => onFocus(null)}
        className={cn(cardClass, 'min-h-11 w-[76px] flex-col items-center justify-center px-1 text-center text-sm font-bold leading-tight')}
      >
        <span className="numeral block text-[2rem]">{liveCount}</span> live now
      </button>
      {cards.map(card => (
        <GameCard key={card.id} card={card} pressed={focusId === card.id} onPress={() => onFocus(card.id)} />
      ))}
    </div>
  )
}

function GameCard({ card, pressed, onPress }: { card: GameCardView; pressed: boolean; onPress: () => void }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onPress} className={cn(cardClass, 'min-h-11 w-44 flex-col px-2.5 py-2 text-left')}>
      <span className="block whitespace-nowrap text-xs font-bold uppercase tracking-[0.04em] text-ink-muted">
        {card.live ? (
          <span className="text-stamp">
            <LiveDot />
            {card.status}
          </span>
        ) : (
          <>{card.upcoming && 'Next · '}{card.status}</>
        )}
      </span>{' '}
      <span className="mb-1.5 mt-0.5 block truncate text-sm font-bold leading-tight">{card.title}</span>
      {card.sides.map((side, i) => (
        <span key={i} className="grid h-[26px] grid-cols-[44px_1fr_26px_26px] items-center gap-1">
          {' '}
          <span className="truncate text-sm font-bold">{side.abbr}</span>
          <span aria-hidden="true" className="h-2 border border-rule bg-paper-shade">
            <span className="block h-full bg-ink" style={{ width: `${side.share}%` }} />
          </span>{' '}
          <span className="text-right text-xs text-ink-muted">
            {side.count}
            <span className="sr-only"> {side.count === 1 ? 'entry' : 'entries'},</span>
          </span>{' '}
          <span className="numeral text-right text-2xl">{side.score ?? ''}</span>
        </span>
      ))}
    </button>
  )
}
