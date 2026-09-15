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
  perfect: 'bg-emerald-500 md:bg-emerald-100 md:text-emerald-800',
  busted: 'bg-red-300 md:bg-red-50 md:text-red-700',
  alive: 'bg-amber-400 md:bg-amber-100 md:text-amber-900',
  no_picks: 'bg-muted-foreground/30 md:bg-muted md:text-muted-foreground',
  hidden: 'border border-dashed border-muted-foreground/40 text-muted-foreground/70 md:border-border',
}

/** Shared sizing: a dot on phones, a labeled pill from `md` up. */
export const CELL_SIZE = 'inline-flex shrink-0 items-center justify-center rounded-[3px] size-3 md:h-6 md:w-7 md:rounded-md'

/**
 * One cell per played week, oldest first. Green perfect, red busted, amber still
 * alive, gray no picks, hollow while hidden. Phones get dots; wider screens get
 * pills carrying the points. Every cell is labeled for screen readers and hover.
 */
export function WeekStrip({ cells, className }: Props) {
  if (cells.length === 0) return null
  return (
    <div className={cn('flex flex-wrap items-center gap-[3px] md:gap-1', className)}>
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
            className={cn(CELL_SIZE, CELL_STYLES[key], 'md:text-[11px] md:font-semibold md:tabular-nums')}
          >
            <span className="hidden md:inline">{text}</span>
          </span>
        )
      })}
    </div>
  )
}
