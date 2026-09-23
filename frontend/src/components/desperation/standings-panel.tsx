'use client'

import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { rankByPoints } from '@/lib/desperation/scoring'
import type { BoardPayload, BoardEntry } from '@/lib/desperation/types'
import { fmtLockCT } from './format'
import type { WeekResult } from '@/lib/desperation/types'
import { WeekStrip, CELL_STYLES } from './week-strip'

interface Props {
  board: BoardPayload
}

/**
 * Season standings. Ranked by Season (finalized weeks only). Each row carries a
 * strip of every week played so far — dots on phones, point pills on wider
 * screens — and expands to a week-by-week X/Y · points list. Your own row
 * starts open. Other players' current week stays hidden until the Sunday lock.
 */
export function StandingsPanel({ board }: Props) {
  const { entries, currentWeek, weeks } = board
  const ranked = useMemo(() => {
    const rows = rankByPoints(entries.map((e) => ({ entryId: e.id, points: e.seasonPoints })))
    const byId = new Map(entries.map((e) => [e.id, e]))
    return rows.map((r) => ({ ...r, entry: byId.get(r.entryId)! }))
  }, [entries])

  const me = entries.find((e) => e.isMe)
  const [open, setOpen] = useState<Set<string>>(() => new Set(me ? [me.id] : []))
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const current = weeks.find((w) => w.week_number === currentWeek)
  const currentDone = current?.status === 'final'
  const hiddenTitle = current ? `Hidden until ${fmtLockCT(current.lock_at)}` : 'Hidden until the week locks'

  // rank | player | strip | season   (phones: strip drops under the player name)
  const grid = 'grid grid-cols-[1.75rem_minmax(0,1fr)_auto] md:grid-cols-[2rem_minmax(0,1fr)_auto_3.5rem] items-center gap-x-2 sm:gap-x-3'

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-md border border-rule bg-paper shadow-sheet">
        <div className={cn(grid, 'border-b border-rule bg-paper-shade px-2 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted sm:px-3')}>
          <span>#</span>
          <span>Player</span>
          <span className="hidden md:block">Weeks</span>
          <span className="text-right">Season</span>
        </div>

        {ranked.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-ink-muted">No entries yet</p>
        ) : (
          <ul className="divide-y divide-rule">
            {ranked.map((r) => {
              const isOpen = open.has(r.entryId)
              return (
                <StandingsRow
                  key={r.entryId}
                  entry={r.entry}
                  rank={r.tied ? `T${r.rank}` : String(r.rank)}
                  seasonPoints={r.points}
                  isOpen={isOpen}
                  onToggle={() => toggle(r.entryId)}
                  grid={grid}
                  hiddenTitle={hiddenTitle}
                />
              )
            })}
          </ul>
        )}
      </div>

      <Legend />

      <p className="text-xs text-ink-muted">
        {currentWeek !== null && !currentDone
          ? `Week ${currentWeek} points join the Season total when the week's last game ends.`
          : 'Season counts every finished week.'}{' '}
        Ties share a rank. There are no tiebreakers.
      </p>
    </div>
  )
}

interface RowProps {
  entry: BoardEntry
  rank: string
  seasonPoints: number
  isOpen: boolean
  onToggle: () => void
  grid: string
  hiddenTitle: string
}

function StandingsRow({ entry, rank, seasonPoints, isOpen, onToggle, grid, hiddenTitle }: RowProps) {
  const detailId = `week-detail-${entry.id}`
  return (
    <li className={cn(isOpen && 'bg-paper-shade')}>
      {/* Whole row is a tap target; the button carries keyboard + a11y state */}
      <div
        role="presentation"
        onClick={onToggle}
        className={cn(grid, 'min-h-12 cursor-pointer px-2 py-2.5 text-sm transition-colors duration-150 hover:bg-paper-shade sm:px-3')}
      >
        <span className="numeral text-lg text-ink-muted">{rank}</span>

        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={detailId}
          onClick={(e) => { e.stopPropagation(); onToggle() }}
          className={cn(
            'flex min-w-0 max-w-full items-center gap-1 justify-self-start rounded-sm text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ledger focus-visible:ring-offset-1',
            entry.isMe && 'font-bold'
          )}
        >
          <ChevronRight className={cn('size-3.5 shrink-0 text-ink-muted transition-transform duration-150', isOpen && 'rotate-90')} aria-hidden="true" />
          <span className={cn('truncate', entry.isMe && 'hl')}>{entry.name}{entry.isMe && ' (you)'}</span>
        </button>

        <span className="numeral text-right text-2xl md:col-start-4">{seasonPoints}</span>

        <WeekStrip cells={entry.weekly} className="col-start-2 row-start-2 mt-1.5 md:col-start-3 md:row-start-1 md:mt-0" />
      </div>

      {isOpen && (
        <div id={detailId} data-testid={detailId} className="px-2 pb-3 pt-1 sm:px-3">
          {entry.weekly.length === 0 ? (
            <p className="text-xs text-ink-muted">No weeks played yet.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm md:grid-cols-3 md:gap-x-8 lg:grid-cols-4">
              {entry.weekly.map((cell) => (
                <WeekDetailLine key={cell.week_number} weekNumber={cell.week_number} result={cell.result} hiddenTitle={hiddenTitle} />
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * One expanded-row line: Week N · X/Y · points · unit, in fixed columns so the
 * numbers line up down the list. A bust is a red 0 with the same "pts" unit as
 * a perfect week; the word itself would break the alignment and the red says it.
 */
function WeekDetailLine({ weekNumber, result, hiddenTitle }: { weekNumber: number; result: WeekResult | null; hiddenTitle: string }) {
  return (
    <li className="grid grid-cols-[auto_1fr_2rem_1.5rem] items-baseline gap-x-1.5 whitespace-nowrap border-b border-dashed border-rule py-1 tabular-nums md:grid-cols-[auto_1fr_2.25rem_1.75rem] md:gap-x-2">
      <span className="text-ink-muted">
        <span className="md:hidden">W{weekNumber}</span>
        <span className="hidden md:inline">Week {weekNumber}</span>
      </span>
      {result === null ? (
        <span className="col-span-3 text-right text-xs text-ink-muted" title={hiddenTitle}>Hidden until lock</span>
      ) : result.state === 'no_picks' ? (
        <>
          <span className="text-right text-ink-muted">0 picks</span>
          <span className="text-right font-semibold text-ink-muted">0</span>
          <span />
        </>
      ) : (
        <>
          <span className="text-right font-medium">{result.right}/{result.counted}</span>
          <span
            className={cn(
              'text-right font-semibold',
              result.state === 'busted' && 'text-stamp',
              result.state === 'perfect' && 'text-ledger'
            )}
          >
            {result.points}
          </span>
          <span className="text-xs text-ink-muted">{result.pointsLabel}</span>
        </>
      )}
    </li>
  )
}

function Legend() {
  const items: Array<[keyof typeof CELL_STYLES, string]> = [
    ['perfect', 'Perfect'],
    ['busted', 'Busted'],
    ['alive', 'Alive'],
    ['no_picks', 'No picks'],
    ['hidden', 'Hidden until lock'],
  ]
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-ink-muted" aria-label="Week strip legend">
      {items.map(([key, label]) => (
        <li key={key} className="flex items-center gap-1.5">
          {/* Legend always shows the phone marks (solid / slashed / hollow / dashed) */}
          <span aria-hidden="true" className={cn('inline-flex size-3.5 shrink-0 rounded-[2px]', phoneStyle(CELL_STYLES[key]))} />
          {label}
        </li>
      ))}
    </ul>
  )
}

function phoneStyle(classes: string): string {
  return classes.split(/\s+/).filter((c) => !c.startsWith('md:')).join(' ')
}
