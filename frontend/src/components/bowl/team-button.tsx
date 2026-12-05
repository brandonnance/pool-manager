import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { TeamSnap } from '@/lib/bowl/bracket'

/**
 * One side of a game on the entry sheet. The whole button is the tap target (44px
 * minimum). The name gets nearly all the width: a 151px phone button leaves 113px, so a
 * single word up to 13 letters ("Massachusetts") fits on one line. Names wrap between
 * words to two lines at most; a word is never split without a hyphen. With no team yet
 * it is a dashed, disabled slot showing `placeholder`.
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
  const base =
    'flex min-h-11 w-full min-w-0 items-center gap-1 rounded-md border px-1.5 py-1.5 text-left text-sm leading-tight md:gap-1.5 md:px-2'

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
      {/* The check sits on the logo's corner, so it takes no width from the name and a tap never reflows it. */}
      <span className="relative shrink-0">
        {team.logo ? (
          // Remote ESPN logo, decorative (the name is the label); same treatment as Desperation's game cards.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={team.logo} alt="" width={24} height={24} loading="lazy" decoding="async" className="block size-5 md:size-6" />
        ) : (
          <span aria-hidden="true" className="block size-5 rounded-full bg-paper-shade md:size-6" />
        )}
        {selected && (
          <span
            aria-hidden="true"
            className="absolute -bottom-1 -right-0.5 grid size-3.5 place-items-center rounded-full bg-ink text-paper ring-2 ring-ledger-tint"
          >
            <Check strokeWidth={4} className="size-2.5" />
          </span>
        )}
      </span>
      {/* No overflow-wrap: a word too long for the line is clipped (with an ellipsis where the browser can), never split. */}
      <span className="line-clamp-2 min-w-0 flex-1 text-ellipsis hyphens-auto">
        {tag && <span className="text-xs font-normal text-ink-muted tabular-nums">{tag}</span>}
        {tag && ' '}
        {team.name}
      </span>
    </button>
  )
}
