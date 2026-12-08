'use client'

import { useEffect, useRef, useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { usePageFreshness } from '@/hooks/use-page-freshness'
import { createClient, type RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { sheetHeadingClass } from '@/components/brand/public-shell'
import { MARKS } from './square-cell'
import { formatRoundWins as formatRoundWinsFromConfig } from '@/lib/squares/round-config'
import { winningRoundFor } from '@/lib/squares'
import { isBowlSeason } from '@/lib/squares/event-types'
import { isIncluded } from '@/lib/squares/bowl-season'
import { useScoreRefresh } from '@/hooks/use-score-refresh'
import { onPoolGameRows } from '@/lib/squares/realtime-filter'
import { BowlGameDays, BowlGameSummary } from './bowl-game-list'

interface Game {
  id: string
  game_name: string
  home_team: string
  away_team: string
  home_score: number | null
  away_score: number | null
  halftime_home_score: number | null
  halftime_away_score: number | null
  q1_home_score: number | null
  q1_away_score: number | null
  q3_home_score: number | null
  q3_away_score: number | null
  status: string | null
  round: string
  current_period: number | null
  current_clock: string | null
  pays_halftime: boolean | null
  display_order: number | null
  game_time: string | null
  /** false = left out by the commissioner (bowl season); never shown here */
  included?: boolean | null
}

// Format quarter/period display
function formatGameClock(period: number | null, clock: string | null): string | null {
  if (period === null || clock === null) return null

  const periodLabel = period <= 4 ? `Q${period}` : period === 5 ? 'OT' : `OT${period - 4}`
  return `${periodLabel} ${clock}`
}

interface Winner {
  id: string
  square_id: string | null
  win_type: string
  payout: number | null
  winner_name: string | null
  sq_game_id: string
}

interface ScoreChange {
  id: string
  home_score: number
  away_score: number
  change_order: number
  sq_game_id: string | null
  quarter_marker?: string[] | null
}

interface Square {
  id: string
  row_index: number
  col_index: number
  participant_name: string | null
}

interface PublicRealtimeGamesProps {
  sqPoolId: string
  initialGames: Game[]
  initialWinners: Winner[]
  initialScoreChanges: ScoreChange[]
  initialSquares: Square[]
  rowNumbers: number[] | null
  colNumbers: number[] | null
  reverseScoring: boolean
  scoringMode: string | null
  eventType?: string
  /** Before numbers are drawn a bowl-season pool still shows its schedule */
  numbersLocked?: boolean
  /**
   * Keep asking the server to refresh scores from ESPN while the page is open:
   * the page's own `refreshesScoresOnView` (never a single-game or completed pool)
   */
  refreshesScores?: boolean
}

function createAnonClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
}

export function PublicRealtimeGames({
  sqPoolId,
  initialGames,
  initialWinners,
  initialScoreChanges,
  initialSquares,
  rowNumbers,
  colNumbers,
  reverseScoring,
  scoringMode,
  eventType = 'nfl_playoffs',
  numbersLocked = true,
  refreshesScores = false,
}: PublicRealtimeGamesProps) {
  const router = useRouter()
  const { onChannelStatus, forgetChannel } = usePageFreshness()
  const bowlSeason = isBowlSeason(eventType)
  const [games, setGames] = useState<Game[]>(initialGames)
  const [winners, setWinners] = useState<Winner[]>(initialWinners)
  const [scoreChanges, setScoreChanges] = useState<ScoreChange[]>(initialScoreChanges)
  const [squares, setSquares] = useState<Square[]>(initialSquares ?? [])

  // A fresh server render (router.refresh) replaces what realtime had patched:
  // the server's copy is the truth, and it is how a newly added game arrives.
  const [serverData, setServerData] = useState({ initialGames, initialWinners, initialScoreChanges, initialSquares })
  if (
    serverData.initialGames !== initialGames ||
    serverData.initialWinners !== initialWinners ||
    serverData.initialScoreChanges !== initialScoreChanges ||
    serverData.initialSquares !== initialSquares
  ) {
    setServerData({ initialGames, initialWinners, initialScoreChanges, initialSquares })
    setGames(initialGames)
    setWinners(initialWinners)
    setScoreChanges(initialScoreChanges)
    setSquares(initialSquares ?? [])
  }

  // One page refresh for a burst of changes (loading 40 games arrives as 40 events)
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const refreshSoon = useRef(() => {})
  useEffect(() => {
    refreshSoon.current = () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current)
      refreshTimer.current = setTimeout(() => router.refresh(), 1500)
    }
    return () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current)
    }
  }, [router])

  // College Football, NFL playoffs and March Madness: keep scores moving while
  // the page is open. The page's own server render already asked once, so no
  // extra request on load.
  useScoreRefresh(sqPoolId, { enabled: refreshesScores, onChanged: () => refreshSoon.current() })

  // This pool's game ids for subscription filtering (on the server for up to 100
  // games, and in the handlers always). Keyed on the ids themselves, so a page
  // refresh that brings the same games keeps the channels open.
  const gameIdsKey = useMemo(() => initialGames.map((g) => g.id).sort().join(','), [initialGames])
  const gameIds = useMemo(() => (gameIdsKey ? gameIdsKey.split(',') : []), [gameIdsKey])

  // Create a lookup map for squares by position
  const squaresByPosition = useMemo(() => {
    const map = new Map<string, Square>()
    for (const sq of squares) {
      map.set(`${sq.row_index}-${sq.col_index}`, sq)
    }
    return map
  }, [squares])

  // Helper to get winner name for a given score
  const getWinnerForScore = (homeScore: number, awayScore: number, isReverse: boolean) => {
    if (!rowNumbers || !colNumbers) return null

    const homeDigit = homeScore % 10
    const awayDigit = awayScore % 10

    let rowIdx: number
    let colIdx: number

    if (isReverse) {
      rowIdx = rowNumbers.indexOf(awayDigit)
      colIdx = colNumbers.indexOf(homeDigit)
    } else {
      rowIdx = rowNumbers.indexOf(homeDigit)
      colIdx = colNumbers.indexOf(awayDigit)
    }

    if (rowIdx === -1 || colIdx === -1) return null

    const square = squaresByPosition.get(`${rowIdx}-${colIdx}`)
    return square?.participant_name ?? 'Unclaimed'
  }

  // Subscribe to game changes
  useEffect(() => {
    const supabase = createAnonClient()

    const channel = supabase
      .channel(`public-games-${sqPoolId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'sq_games',
          filter: `sq_pool_id=eq.${sqPoolId}`,
        },
        (payload) => {
          // A game added or removed changes the list itself: reload it from the server
          if (payload.eventType !== 'UPDATE') {
            refreshSoon.current()
            return
          }
          const updated = payload.new as Database['public']['Tables']['sq_games']['Row']
          setGames((prev) => {
            // A game this page does not have yet (left out before, counted again now)
            if (!prev.some((g) => g.id === updated.id)) refreshSoon.current()
            return prev.map((g) =>
              g.id === updated.id
                ? {
                    ...g,
                    home_score: updated.home_score,
                    away_score: updated.away_score,
                    halftime_home_score: updated.halftime_home_score,
                    halftime_away_score: updated.halftime_away_score,
                    q1_home_score: updated.q1_home_score,
                    q1_away_score: updated.q1_away_score,
                    q3_home_score: updated.q3_home_score,
                    q3_away_score: updated.q3_away_score,
                    status: updated.status,
                    home_team: updated.home_team,
                    away_team: updated.away_team,
                    game_name: updated.game_name,
                    current_period: updated.current_period,
                    current_clock: updated.current_clock,
                    round: updated.round,
                    pays_halftime: updated.pays_halftime,
                    display_order: updated.display_order,
                    game_time: updated.game_time,
                    included: updated.included,
                  }
                : g
            )
          })
        }
      )
      .subscribe((status) => onChannelStatus('games', status))

    return () => {
      forgetChannel('games')
      supabase.removeChannel(channel)
    }
  }, [sqPoolId, onChannelStatus, forgetChannel])

  // Subscribe to winner changes
  useEffect(() => {
    if (gameIds.length === 0) return

    const supabase = createAnonClient()

    const channel = onPoolGameRows(
      supabase.channel(`public-winners-${sqPoolId}`),
      'sq_winners',
      gameIds,
      (payload: RealtimePostgresChangesPayload<Database['public']['Tables']['sq_winners']['Row']>) => {
        if (payload.eventType === 'INSERT') {
          const newWinner = payload.new as Database['public']['Tables']['sq_winners']['Row']
          if (gameIds.includes(newWinner.sq_game_id)) {
            setWinners((prev) => [...prev, newWinner as Winner])
          }
        } else if (payload.eventType === 'DELETE') {
          const deleted = payload.old as { id: string }
          setWinners((prev) => prev.filter((w) => w.id !== deleted.id))
        }
      }
    ).subscribe((status) => onChannelStatus('winners', status))

    return () => {
      forgetChannel('winners')
      supabase.removeChannel(channel)
    }
  }, [sqPoolId, gameIds, onChannelStatus, forgetChannel])

  // Subscribe to score changes (for score_change and hybrid modes)
  useEffect(() => {
    if (scoringMode !== 'score_change' && scoringMode !== 'hybrid') return
    if (gameIds.length === 0) return

    const supabase = createAnonClient()

    const channel = onPoolGameRows(
      supabase.channel(`public-score-changes-${sqPoolId}`),
      'sq_score_changes',
      gameIds,
      (payload: RealtimePostgresChangesPayload<Database['public']['Tables']['sq_score_changes']['Row']>) => {
        if (payload.eventType === 'INSERT') {
          const newChange = payload.new as Database['public']['Tables']['sq_score_changes']['Row']
          if (newChange.sq_game_id && gameIds.includes(newChange.sq_game_id)) {
            setScoreChanges((prev) => [...prev, newChange as ScoreChange])
          }
        } else if (payload.eventType === 'UPDATE') {
          const updated = payload.new as Database['public']['Tables']['sq_score_changes']['Row']
          if (updated.sq_game_id && gameIds.includes(updated.sq_game_id)) {
            setScoreChanges((prev) =>
              prev.map((sc) => (sc.id === updated.id ? { ...sc, ...updated } as ScoreChange : sc))
            )
          }
        } else if (payload.eventType === 'DELETE') {
          const deleted = payload.old as { id: string }
          setScoreChanges((prev) => prev.filter((sc) => sc.id !== deleted.id))
        }
      }
    ).subscribe((status) => onChannelStatus('score-changes', status))

    return () => {
      forgetChannel('score-changes')
      supabase.removeChannel(channel)
    }
  }, [sqPoolId, gameIds, scoringMode, onChannelStatus, forgetChannel])

  // Group winners by change_order for score change log - includes both score_change and hybrid types
  const winnersByChangeOrder = new Map<number, Winner[]>()
  for (const w of winners) {
    if (w.win_type === 'score_change' || w.win_type === 'score_change_reverse' ||
        w.win_type.startsWith('hybrid_')) {
      const order = w.payout ?? 0
      if (!winnersByChangeOrder.has(order)) {
        winnersByChangeOrder.set(order, [])
      }
      winnersByChangeOrder.get(order)!.push(w)
    }
  }

  // Calculate wins by participant name for leaderboard with round breakdown
  interface RoundWins {
    total: number
    rounds: Record<string, number>
  }
  const winsByName = new Map<string, RoundWins>()

  // Create game lookup for round info
  const gamesById = new Map(games.map((g) => [g.id, g]))

  for (const winner of winners) {
    if (winner.winner_name) {
      const current = winsByName.get(winner.winner_name) ?? {
        total: 0,
        rounds: {},
      }

      current.total++

      // Get the round from the game
      const game = gamesById.get(winner.sq_game_id)
      if (game) {
        const roundKey = winningRoundFor(game.round, winner.win_type) ?? game.round
        current.rounds[roundKey] = (current.rounds[roundKey] ?? 0) + 1
      }

      winsByName.set(winner.winner_name, current)
    }
  }

  const leaderboardEntries = Array.from(winsByName.entries())
    .map(([name, stats]) => ({ name, ...stats }))
    .sort((a, b) => b.total - a.total)

  // Check if this is a playoff pool (has rounds other than single_game)
  const isPlayoffPool = games.some((g) => g.round !== 'single_game')

  // A game the commissioner left out is not part of the pool: never listed here
  const visibleGames = games.filter(isIncluded)

  return (
    <div className={cn("grid gap-6", isPlayoffPool ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
      {/* Games Column */}
      <div className={cn(isPlayoffPool ? "lg:col-span-3" : "lg:col-span-2", "space-y-4")}>
        <h2 className={sheetHeadingClass}>Games</h2>

        {/* Bowl season: about 40 games, so a list by day instead of a wall of cards */}
        {bowlSeason && (
          <Card>
            <CardContent>
              <BowlGameDays
                games={visibleGames}
                renderGame={(game) => (
                  <BowlGameSummary
                    game={game}
                    grid={{ squares, rowNumbers, colNumbers, reverseScoring, numbersLocked }}
                  />
                )}
              />
            </CardContent>
          </Card>
        )}

        {!bowlSeason && (
        <div className="grid gap-4 sm:grid-cols-2">
          {visibleGames.map((game) => {
            const isFinal = game.status === 'final'
            const isLive = game.status === 'in_progress'
            const isScheduled = !isFinal && !isLive

            // For quarter mode, show the most recent available score
            // Priority: final > q3 > halftime > q1
            let displayHomeScore: number | null = null
            let displayAwayScore: number | null = null
            let currentPeriod = ''

            if (scoringMode === 'quarter') {
              if (game.home_score !== null && game.away_score !== null) {
                displayHomeScore = game.home_score
                displayAwayScore = game.away_score
                currentPeriod = 'Final'
              } else if (game.q3_home_score !== null && game.q3_away_score !== null) {
                displayHomeScore = game.q3_home_score
                displayAwayScore = game.q3_away_score
                currentPeriod = 'End Q3'
              } else if (game.halftime_home_score !== null && game.halftime_away_score !== null) {
                displayHomeScore = game.halftime_home_score
                displayAwayScore = game.halftime_away_score
                currentPeriod = 'Halftime'
              } else if (game.q1_home_score !== null && game.q1_away_score !== null) {
                displayHomeScore = game.q1_home_score
                displayAwayScore = game.q1_away_score
                currentPeriod = 'End Q1'
              }
            } else {
              // Score change mode uses game.home_score/away_score directly
              displayHomeScore = game.home_score
              displayAwayScore = game.away_score
            }

            const hasScores = displayHomeScore !== null && displayAwayScore !== null

            return (
              <div
                key={game.id}
                className={cn(
                  'rounded-md border bg-paper p-4 shadow-sheet',
                  isScheduled && 'border-rule',
                  // In progress: stamp-red edge that breathes
                  isLive && 'border-stamp animate-game-live',
                  isFinal && 'border-rule'
                )}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className={cn(
                    'text-sm font-bold',
                    isScheduled ? 'text-ink-muted' : 'text-ink'
                  )}>
                    {game.game_name}
                  </span>
                  <div className="flex items-center gap-2">
                    {scoringMode === 'quarter' && isLive && currentPeriod && (
                      <span className="text-xs font-semibold text-stamp">{currentPeriod}</span>
                    )}
                    <Badge
                      variant={isFinal ? 'secondary' : 'outline'}
                      className={cn(isLive && 'border-stamp text-stamp')}
                    >
                      {isLive && <span aria-hidden="true" className="size-1.5 rounded-full bg-stamp motion-safe:animate-pulse" />}
                      {isFinal
                        ? 'Final'
                        : isLive
                        ? formatGameClock(game.current_period, game.current_clock) || 'Live'
                        : 'Scheduled'}
                    </Badge>
                  </div>
                </div>
                <div className="flex items-center justify-center gap-4">
                  <div className="text-center flex-1">
                    <div className="truncate text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                      {game.away_team}
                    </div>
                    <div className={cn('numeral mt-1 text-5xl', isScheduled ? 'text-ink-muted' : 'text-ink')}>
                      {hasScores ? displayAwayScore : '–'}
                    </div>
                  </div>
                  <div className="text-sm text-ink-muted">at</div>
                  <div className="text-center flex-1">
                    <div className="truncate text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                      {game.home_team}
                    </div>
                    <div className={cn('numeral mt-1 text-5xl', isScheduled ? 'text-ink-muted' : 'text-ink')}>
                      {hasScores ? displayHomeScore : '–'}
                    </div>
                  </div>
                </div>
                {/* Quarter scores for quarter mode */}
                {scoringMode === 'quarter' && (
                  <div className="mt-3 grid grid-cols-4 gap-2 border-t border-rule pt-3 text-center text-xs">
                    <div>
                      <div className="font-semibold uppercase tracking-[0.06em] text-ink-muted">Q1</div>
                      <div className="numeral text-xl">
                        {game.q1_away_score ?? '-'} - {game.q1_home_score ?? '-'}
                      </div>
                    </div>
                    <div>
                      <div className="font-semibold uppercase tracking-[0.06em] text-ink-muted">Half</div>
                      <div className="numeral text-xl">
                        {game.halftime_away_score ?? '-'} - {game.halftime_home_score ?? '-'}
                      </div>
                    </div>
                    <div>
                      <div className="font-semibold uppercase tracking-[0.06em] text-ink-muted">Q3</div>
                      <div className="numeral text-xl">
                        {game.q3_away_score ?? '-'} - {game.q3_home_score ?? '-'}
                      </div>
                    </div>
                    <div>
                      <div className="font-semibold uppercase tracking-[0.06em] text-ink-muted">Final</div>
                      <div className="numeral text-xl text-ink">
                        {game.away_score ?? '-'} - {game.home_score ?? '-'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Current winners based on score */}
                {hasScores && (isLive || isFinal) && (
                  <div className="mt-3 border-t border-rule pt-3 text-sm">
                    <p className="mb-1.5 text-center text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                      {isLive ? 'Winning right now' : 'Won'}
                    </p>
                    <div className="flex flex-wrap justify-center gap-x-4 gap-y-2">
                      {/* Forward winner: from the score on show (in quarter mode
                          that is the latest quarter entered, not the empty final) */}
                      <span className={cn('hl font-bold', `hl-${roundMarkFill(game.round)}`)}>
                        {getWinnerForScore(displayHomeScore!, displayAwayScore!, false)}
                      </span>
                      {/* Reverse winner: its own win even when it is the same square */}
                      {reverseScoring && (
                        <span className="inline-flex items-baseline gap-1.5">
                          <span className="text-xs text-ink-muted">Reverse</span>
                          <span className="hl hl-pink font-bold">
                            {getWinnerForScore(displayHomeScore!, displayAwayScore!, true)}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        )}

        {/* Score Change Log for score_change and hybrid modes */}
        {(scoringMode === 'score_change' || scoringMode === 'hybrid') && scoreChanges.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className={sheetHeadingClass}>Every score</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="divide-y divide-rule">
                {scoreChanges
                  .filter((sc) => sc.sq_game_id === games[0]?.id)
                  .sort((a, b) => b.change_order - a.change_order)
                  .map((change) => {
                    const changeWinners = winnersByChangeOrder.get(change.change_order) || []
                    const homeDigit = change.home_score % 10
                    const awayDigit = change.away_score % 10

                    return (
                      <li key={change.id} className="py-3">
                        <div className="flex items-center justify-between">
                          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                            <span className="w-7 text-xs tabular-nums text-ink-muted">
                              {change.change_order}.
                            </span>
                            <span className="numeral text-3xl text-ink">
                              {change.away_score}–{change.home_score}
                            </span>
                            <span className="text-xs text-ink-muted">
                              square {awayDigit}-{homeDigit}
                            </span>
                            {change.quarter_marker && change.quarter_marker.length > 0 && (
                              <>
                                {change.quarter_marker.map((qm) => (
                                  <Badge key={qm} variant="outline" className={cn(qm === 'final' && 'border-stamp text-stamp')}>
                                    {qm === 'q1' ? 'Q1' :
                                     qm === 'halftime' ? 'HALF' :
                                     qm === 'q3' ? 'Q3' :
                                     qm === 'final' ? 'FINAL' :
                                     qm.toUpperCase()}
                                  </Badge>
                                ))}
                              </>
                            )}
                          </div>
                        </div>

                        {changeWinners.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5 pl-10 text-sm">
                            {changeWinners.map((winner) => {
                              const isReverse = winner.win_type.includes('_reverse')
                              return (
                                <span key={winner.id} className="inline-flex items-baseline gap-1.5">
                                  {isReverse && <span className="text-xs text-ink-muted">Reverse</span>}
                                  <span className={cn('hl font-semibold', isReverse ? 'hl-pink' : 'hl-green')}>
                                    {winner.winner_name || 'Unclaimed'}
                                  </span>
                                </span>
                              )
                            })}
                          </div>
                        )}
                      </li>
                    )
                  })}
              </ol>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Winners Column */}
      <div className="space-y-4">
        <h2 className={sheetHeadingClass}>Winners</h2>
        {leaderboardEntries.length > 0 ? (
          <Card>
            <CardContent>
              <ol className="divide-y divide-rule">
                {leaderboardEntries.map((entry) => (
                  <li key={entry.name} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                    <span className="truncate font-medium">{entry.name}</span>
                    {isPlayoffPool ? (
                      <span className="whitespace-nowrap text-xs text-ink-muted">
                        {formatRoundWinsFromConfig(eventType, entry.rounds)}
                      </span>
                    ) : (
                      <span className="whitespace-nowrap text-ink-muted">
                        <span className="numeral text-xl text-ink">{entry.total}</span> win{entry.total !== 1 ? 's' : ''}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="py-6 text-center text-ink-muted">
              No winners yet
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}

/** Same highlighter the grid uses for this round's winning square. */
function roundMarkFill(round: string): string {
  return MARKS[round as keyof typeof MARKS]?.fill ?? 'green'
}
