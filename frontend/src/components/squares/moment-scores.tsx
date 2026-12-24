import { MOMENT_LABEL, scoreAt, type Moment, type QuarterScores } from '@/lib/squares/win-moments'
import { cn } from '@/lib/utils'

const COLUMNS: Record<number, string> = { 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' }

/** A game card's row of scores, one box for each moment that has a winner. Just the final needs no row: the card shows it. */
export function MomentScores({ game, moments, className, labelClassName, scoreClassName }: {
  game: QuarterScores
  moments: Moment[]
  className?: string
  labelClassName?: string
  scoreClassName?: string
}) {
  if (moments.length < 2) return null
  return (
    <div data-testid="moments" className={cn('mt-3 grid gap-2 border-t pt-3 text-center text-xs', COLUMNS[moments.length], className)}>
      {moments.map((m) => {
        const { home, away } = scoreAt(game, m)
        return (
          <div key={m}>
            <div className={labelClassName}>{MOMENT_LABEL[m]}</div>
            <div className={scoreClassName}>{away ?? '-'} - {home ?? '-'}</div>
          </div>
        )
      })}
    </div>
  )
}
