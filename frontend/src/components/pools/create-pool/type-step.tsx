'use client'

import type { CreatablePoolType, PoolTypeCard } from '@/lib/pools/pool-type-choices'
import { cn } from '@/lib/utils'

/** Step 1: one card per kind of pool. A card that is switched off shows, greyed, as Coming soon. */
export function TypeStep({
  cards,
  onChoose,
}: {
  cards: PoolTypeCard[] | null
  onChoose: (type: CreatablePoolType) => void
}) {
  if (!cards) return <p className="text-sm text-muted-foreground">Loading…</p>

  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {cards.map((card) => (
        <button
          key={card.type}
          type="button"
          disabled={!card.available}
          onClick={() => onChoose(card.type)}
          className={cn(
            'flex min-h-11 flex-col items-start rounded-lg border border-border p-3 text-left transition-colors',
            card.available
              ? 'hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ledger'
              : 'cursor-not-allowed bg-muted/40 text-muted-foreground'
          )}
        >
          <span className="font-medium">{card.name}</span>
          <span className="text-xs text-muted-foreground">{card.line}</span>
          {!card.available && (
            <span className="mt-1 text-xs font-semibold uppercase tracking-wide">Coming soon</span>
          )}
        </button>
      ))}
    </div>
  )
}
