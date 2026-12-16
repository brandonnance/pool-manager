'use client'

import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { PLAYOFF_PLACES, type SeasonFinish } from '@/lib/desperation/playoff'
import type { BoardEntry, BoardPayload } from '@/lib/desperation/types'
import { WeekSummaryLine } from './week-score-line'

/** What the playoff list says under its title: the rule while it runs, the outcome once it is over. */
export function playoffLine(finish: SeasonFinish, seasonWeek: number, playoffWeek: number): string {
  if (!finish.result) return `The top ${PLAYOFF_PLACES} after Week ${seasonWeek}, ties included. Everyone starts at zero and the best Week ${playoffWeek} wins.`
  if (finish.result.winnerIds.length === 0) return `Nobody in the playoff scored in Week ${playoffWeek}, so everyone ties.`
  return `Final. Ranked on Week ${playoffWeek} alone.`
}

/**
 * The playoff list on the Standings tab. Until the playoff week's last game ends it shows
 * what each player can still score and no places (a place would change with every game);
 * then places, points and the winner. Hidden weeks stay hidden: `weekly` is already gated.
 */
export function PlayoffStandings({ board, finish }: { board: BoardPayload; finish: SeasonFinish }) {
  const { playoffWeek, seasonWeek, countsVisible, week } = board
  const byId = new Map(board.entries.map((e) => [e.id, e]))
  const result = finish.result

  const resultOf = (e: BoardEntry) => e.weekly.find((c) => c.week_number === playoffWeek)?.result
  let players = finish.playoffIds.flatMap((id) => byId.get(id) ?? [])
  // Before the lock only my own week is known, so sorting on it would mean nothing
  const everyoneShown = week.week_number === playoffWeek ? countsVisible : players.every((e) => resultOf(e))
  if (result) players = result.rows.flatMap((r) => byId.get(r.entryId) ?? [])
  else if (everyoneShown) players = [...players].sort((a, b) => (resultOf(b)?.points ?? 0) - (resultOf(a)?.points ?? 0))
  const placeOf = new Map(result?.rows.map((r) => [r.entryId, r]))

  return (
    <section aria-labelledby="playoff-standings" className="space-y-2">
      <div>
        <h2 id="playoff-standings" className="font-display text-2xl leading-none">Week {playoffWeek} playoff</h2>
        <p className="mt-1 text-sm text-ink-muted">{playoffLine(finish, seasonWeek, playoffWeek)}</p>
      </div>
      <ul className="divide-y divide-rule overflow-hidden rounded-md border border-rule bg-paper shadow-sheet">
        {players.map((e) => {
          const place = placeOf.get(e.id)
          const cell = e.weekly.find((c) => c.week_number === playoffWeek)
          return (
            <li key={e.id} className="flex min-h-12 items-center gap-x-2 px-2 py-2.5 text-sm sm:gap-x-3 sm:px-3">
              {place && <span className="numeral w-7 shrink-0 text-lg text-ink-muted">{place.tied ? `T${place.rank}` : place.rank}</span>}
              <span className={cn('min-w-0 truncate font-medium', e.isMe && 'font-bold')}>
                <span className={cn(e.isMe && 'hl')}>{e.name}{e.isMe && ' (you)'}</span>
              </span>
              {result?.winnerIds.includes(e.id) && <Badge className="shrink-0">Winner</Badge>}
              <span className="ml-auto shrink-0 text-right">
                {place ? (
                  <span className="numeral text-2xl">{place.points}</span>
                ) : cell?.result ? (
                  <WeekSummaryLine summary={cell.result} />
                ) : cell ? (
                  <span className="text-xs text-ink-muted">Hidden until lock</span>
                ) : (
                  <span className="numeral text-2xl text-ink-muted">0</span>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
