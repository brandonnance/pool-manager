'use client'

import { cn } from '@/lib/utils'
import type { WeekCell, EntryWeekState } from '@/lib/desperation/types'

interface Props {
  cells: WeekCell[]
  className?: string
}

/** Screen-reader / tooltip text for one cell. */
export function describeCell(cell: WeekCell): string {
  const r = cell.result
  if (!r) return `Week ${cell.week_number}: hidden until the week locks`
  if (r.state === 'no_picks') return `Week ${cell.week_number}: no picks`
  return `Week ${cell.week_number}: ${r.state}, ${r.right}/${r.counted}, ${r.points} ${r.pointsLabel}`
}

/**
 * Fill styles per outcome. Phones show solid dots; from `md` up the pills are
 * soft tints so a column of busted weeks (the common case) stays quiet and the
 * rare perfect week is what stands out. Hidden cells are a hollow dashed outline.
 */
export const CELL_STYLES: Record<EntryWeekState | 'hidden', string> = {
  // Phones: solid = perfect, orange = alive, slashed = busted, hollow = no picks, dashed = hidden
  perfect: 'bg-ledger md:bg-hl-green md:text-ink',
  busted:
    'border border-stamp/60 bg-[linear-gradient(135deg,transparent_40%,var(--stamp)_40%,var(--stamp)_60%,transparent_60%)] md:border-0 md:bg-paper-shade md:bg-none md:text-stamp',
  alive: 'border border-ink/40 bg-hl-orange md:border-0 md:text-ink',
  no_picks: 'border border-rule-strong bg-paper md:border-0 md:bg-paper-shade md:text-ink-muted',
  hidden: 'border border-dashed border-field text-ink-muted',
}

/** Shared sizing: a dot on phones, a labeled pill from `md` up. */
export const CELL_SIZE = 'inline-flex shrink-0 items-center justify-center rounded-[2px] size-3.5 md:h-6 md:w-8 md:rounded-sm lg:w-7'

/**
 * One cell per played week, oldest first. Green perfect, red busted, orange still
 * alive, gray no picks, hollow while hidden. Phones get dots; wider screens get
 * pills carrying the points. Every cell is labeled for screen readers and hover.
 */
export function WeekStrip({ cells, className }: Props) {
  if (cells.length === 0) return null
  return (
    <div className={cn('flex flex-wrap items-center gap-[3px] md:gap-1 lg:gap-0.5', className)}>
      {cells.map((cell) => {
        const label = describeCell(cell)
        const key: EntryWeekState | 'hidden' = cell.result ? cell.result.state : 'hidden'
        const text = cell.result ? String(cell.result.points) : '—'
        return (
          <span
            key={cell.week_number}
            role="img"
            aria-label={label}
            title={label}
            className={cn(CELL_SIZE, CELL_STYLES[key], 'md:text-xs md:font-bold md:tabular-nums')}
          >
            <span className="hidden md:inline">{text}</span>
          </span>
        )
      })}
    </div>
  )
}
