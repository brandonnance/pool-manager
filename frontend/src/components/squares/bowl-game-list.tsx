'use client'

import { useState, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { isIncluded } from '@/lib/squares/bowl-season'
import { winnerLines, type WinnerSquare } from '@/lib/squares/game-winners'
import { type GridSize } from '@/lib/squares/grid-size'
import { getRoundLabel } from '@/lib/squares/round-config'
import { BOWL_SEASON_EVENT_TYPE } from '@/lib/squares/event-types'
import {
  groupGamesByDay,
  orderDaysForViewing,
  type GameDay,
} from '@/lib/squares/schedule'
import { useViewerZone } from '@/components/local-time'
import { dayKey, fmtClockZone } from '@/lib/display-time'
import { MARKS, MarkSwatch } from './square-cell'

/** A bowl-season game as its row shows it, on the commissioner page and the public page. */
export interface BowlListGame {
  id: string
  game_name: string
  home_team: string
  away_team: string
  home_score: number | null
  away_score: number | null
  halftime_home_score: number | null
  halftime_away_score: number | null
  round: string
  status: string | null
  pays_halftime: boolean | null
  display_order?: number | null
  current_period: number | null
  current_clock: string | null
  game_time: string | null
  /** undefined before the column exists: treated as included */
  included?: boolean | null
}

export interface BowlGrid {
  squares: WinnerSquare[]
  rowNumbers: number[] | null
  colNumbers: number[] | null
  gridSize: GridSize
  reverseScoring: boolean
  numbersLocked: boolean
}

function clockLabel(period: number | null, clock: string | null): string {
  if (period === null || clock === null) return 'Live'
  const label = period <= 4 ? `Q${period}` : period === 5 ? 'OT' : `OT${period - 4}`
  return `${label} ${clock}`
}

/** Singular round name for a game's tag. */
const ROUND_TAG: Record<string, string> = {
  cfb_bowl: 'Bowl',
  cfp_r1: 'First round',
  cfp_qf: 'Quarterfinal',
  cfp_sf: 'Semifinal',
  cfp_final: 'Championship',
}

/** The round's name next to the same highlighter swatch its winning squares get on the grid. */
export function RoundTag({ round }: { round: string }) {
  const mark = MARKS[round as keyof typeof MARKS]
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
      {mark && <MarkSwatch mark={mark} className="size-3.5" />}
      {ROUND_TAG[round] ?? getRoundLabel(BOWL_SEASON_EVENT_TYPE, round)}
    </span>
  )
}

/**
 * One game: kickoff (the viewer's time), round, status, the teams and score, the halftime
 * score when the game pays halftime, and the winners its scores have decided.
 */
export function BowlGameSummary({ game, grid }: { game: BowlListGame; grid: BowlGrid }) {
  const included = isIncluded(game)
  const timeZone = useViewerZone()
  const isFinal = game.status === 'final'
  const isLive = game.status === 'in_progress'
  const hasScores = game.home_score !== null && game.away_score !== null
  const paysHalftime = game.pays_halftime === true
  const hasHalf = game.halftime_home_score !== null && game.halftime_away_score !== null
  const fill = MARKS[game.round as keyof typeof MARKS]?.fill ?? 'green'

  const lines = grid.numbersLocked ? winnerLines(game, grid) : []
  const openSquare = grid.numbersLocked && included && isFinal && hasScores && !lines.some((l) => l.key === 'normal')

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-sm font-semibold tabular-nums text-ink">
            {game.game_time ? fmtClockZone(game.game_time, timeZone) : 'Time TBD'}
          </span>
          <RoundTag round={game.round} />
          {paysHalftime && <span className="text-xs text-ink-muted">Halftime counts too</span>}
        </div>
        <div className="flex items-center gap-2">
          {!included && <Badge variant="outline">Left out</Badge>}
          {isFinal ? (
            <Badge variant="secondary">Final</Badge>
          ) : isLive ? (
            <Badge variant="outline" className="border-stamp text-stamp">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-stamp motion-safe:animate-pulse" />
              {clockLabel(game.current_period, game.current_clock)}
            </Badge>
          ) : null}
        </div>
      </div>

      <p className="text-sm font-bold text-ink">{game.game_name}</p>
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-ink">
        <span className="inline-flex items-baseline gap-1.5">
          <span>{game.away_team}</span>
          {hasScores && <span className="numeral text-xl">{game.away_score}</span>}
        </span>
        <span className="text-ink-muted">at</span>
        <span className="inline-flex items-baseline gap-1.5">
          <span>{game.home_team}</span>
          {hasScores && <span className="numeral text-xl">{game.home_score}</span>}
        </span>
        {paysHalftime && hasHalf && (
          <span className="text-xs text-ink-muted">
            Half {game.halftime_away_score}-{game.halftime_home_score}
          </span>
        )}
      </p>

      {(lines.length > 0 || openSquare) && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {lines.map((line) => (
            <span key={line.key} className="inline-flex items-baseline gap-1.5">
              <span className={cn('text-xs', line.live ? 'font-semibold text-stamp' : 'text-ink-muted')}>
                {line.label}
              </span>
              <span className={cn('font-bold text-ink', !line.live && `hl hl-${fill}`)}>{line.name}</span>
            </span>
          ))}
          {openSquare && <span className="text-xs text-ink-muted">Final: nobody holds that square</span>}
        </p>
      )}
    </div>
  )
}

function DaySection<T extends BowlListGame>({
  day,
  renderGame,
}: {
  day: GameDay<T>
  renderGame: (game: T) => ReactNode
}) {
  return (
    <section aria-label={day.label}>
      <h3 className="border-b border-rule-strong pb-1 text-sm font-semibold uppercase tracking-[0.06em] text-ink-muted">
        {day.label}
      </h3>
      <ul className="divide-y divide-rule">
        {day.games.map((game) => (
          <li key={game.id} className={cn('py-3', !isIncluded(game) && 'opacity-60')}>
            {renderGame(game)}
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Every game, grouped by kickoff day where the viewer is: today and later first, finished
 * days after under "Earlier games". No game is dropped, dated or not.
 */
export function BowlGameDays<T extends BowlListGame>({
  games,
  renderGame,
}: {
  games: T[]
  renderGame: (game: T) => ReactNode
}) {
  const timeZone = useViewerZone()
  const [now] = useState(() => new Date().toISOString())
  const { upcoming, earlier } = orderDaysForViewing(groupGamesByDay(games, timeZone), dayKey(now, timeZone))

  return (
    <div className="space-y-5">
      {upcoming.map((day) => (
        <DaySection key={day.key ?? 'undated'} day={day} renderGame={renderGame} />
      ))}
      {earlier.length > 0 && (
        <>
          <p className="pt-2 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
            Earlier games, most recent first
          </p>
          {earlier.map((day) => (
            <DaySection key={day.key ?? 'undated'} day={day} renderGame={renderGame} />
          ))}
        </>
      )}
    </div>
  )
}
