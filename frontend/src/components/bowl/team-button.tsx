import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { TeamSnap } from '@/lib/bowl/bracket'

/**
 * One side of a game on the entry sheet. The whole button is the tap target (44px
 * minimum); long names wrap to two lines at most, then truncate. With no team yet it
 * is a dashed, disabled slot showing `placeholder`.
 */
export function TeamButton({
  team,
  tag,
  selected,
  placeholder = 'TBD',
  onPick,
}: {
  team: TeamSnap | null
  /** Shown before the name: "#7" (rank) on bowls, the seed in the bracket. */
  tag?: string
  selected: boolean
  placeholder?: string
  onPick?: () => void
}) {
  const base = 'flex min-h-11 w-full min-w-0 items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-sm leading-tight'

  if (!team) {
    return (
      <button type="button" disabled className={cn(base, 'border-dashed border-rule-strong bg-paper-shade text-ink-muted')}>
        <span className="line-clamp-2">{placeholder}</span>
      </button>
    )
  }

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onPick}
      className={cn(
        base,
        'font-bold text-ink transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ledger',
        selected
          ? 'border-ink bg-ledger-tint ring-1 ring-inset ring-ink'
          : 'border-field bg-paper hover:bg-paper-shade',
      )}
    >
      {team.logo ? (
        // Remote ESPN logo, decorative (the name is the label); same treatment as Desperation's game cards.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={team.logo} alt="" width={24} height={24} loading="lazy" decoding="async" className="size-6 shrink-0" />
      ) : (
        <span aria-hidden="true" className="size-6 shrink-0 rounded-full bg-paper-shade" />
      )}
      {/* Phones leave ~80px for the name: hyphenate a long word rather than clip it. */}
      <span className="line-clamp-2 min-w-0 flex-1 break-words hyphens-auto">
        {tag && <span className="mr-1 text-xs font-normal text-ink-muted tabular-nums">{tag}</span>}
        {team.name}
      </span>
      <Check aria-hidden="true" strokeWidth={3} className={cn('size-4 shrink-0', selected ? 'visible' : 'invisible')} />
    </button>
  )
}
