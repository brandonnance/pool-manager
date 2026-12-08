'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { Database } from '@/types/database'
import { SquaresGrid, type Square } from './squares-grid'
import { PoolSettings } from './pool-settings'
import { AssignNameDialog } from './assign-name-dialog'
import { BowlSeasonGames } from './bowl-season-games'
import { BulkAssignDialog } from './bulk-assign-dialog'
import { EditGameTeamsButton } from './edit-game-teams-button'
import { EspnLoadSquaresButton } from './espn-load-squares-button'
import { LiveScoringControl } from './live-scoring-control'
import { ParticipantSummaryPanel } from './participant-summary-panel'
import { PlayoffScoreEntry } from './playoff-score-entry'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import type { WinningRound } from './square-cell'
import { winningRoundFor } from '@/lib/squares'
import { isBowlSeason } from '@/lib/squares/event-types'
import { gameCounts, isIncluded, postseasonKind } from '@/lib/squares/bowl-season'
import { useScoreRefresh } from '@/hooks/use-score-refresh'
import {
  getRoundConfig,
  getRoundLabel as getRoundLabelFromConfig,
  formatRoundWins as formatRoundWinsFromConfig,
} from '@/lib/squares/round-config'

interface SqGame {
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
  display_order: number | null
  espn_game_id: string | null
  current_period: number | null
  current_clock: string | null
  game_time: string | null
  /** false = the commissioner left this game out (bowl season); undefined before the column exists */
  included?: boolean | null
}

interface SqWinner {
  id: string
  sq_game_id: string
  square_id: string | null
  win_type: string
  payout: number | null
  winner_name: string | null
}

interface PlayoffContentProps {
  sqPoolId: string
  poolId: string
  publicSlug: string | null
  numbersLocked: boolean
  reverseScoring: boolean
  rowNumbers: number[] | null
  colNumbers: number[] | null
  mode: string | null
  eventType?: string
  poolStatus: string
  squares: Square[]
  games: SqGame[]
  winners: SqWinner[]
  isCommissioner: boolean
  isSuperAdmin?: boolean
}

// getRoundLabel is now imported from round-config.ts

// Format quarter/period display
function formatGameClock(period: number | null, clock: string | null): string | null {
  if (period === null || clock === null) return null

  const periodLabel = period <= 4 ? `Q${period}` : period === 5 ? 'OT' : `OT${period - 4}`
  return `${periodLabel} ${clock}`
}

// Simple game display component
function SimplePlayoffGameCard({
  game,
  isCommissioner,
  sqPoolId,
  reverseScoring,
  squares,
  rowNumbers,
  colNumbers,
  eventType,
}: {
  game: SqGame
  isCommissioner: boolean
  sqPoolId: string
  reverseScoring: boolean
  squares: Square[]
  rowNumbers: number[]
  colNumbers: number[]
  eventType?: string
}) {
  const hasScores = game.home_score !== null && game.away_score !== null
  const isFinal = game.status === 'final'

  return (
    <div className="bg-muted/30 rounded-lg p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-medium truncate">{game.game_name}</span>
        <div className="flex items-center gap-1">
          <Badge variant={isFinal ? 'secondary' : game.status === 'in_progress' ? 'default' : 'outline'} className="text-xs">
            {isFinal
              ? 'Final'
              : game.status === 'in_progress'
              ? formatGameClock(game.current_period, game.current_clock) || 'Live'
              : 'Sched'}
          </Badge>
        </div>
      </div>
      <div className="flex items-center justify-center gap-2">
        <div className="text-center flex-1">
          <div className="text-xs font-medium truncate">{game.away_team}</div>
          <div className="text-xl font-bold tabular-nums">
            {hasScores ? game.away_score : '-'}
          </div>
        </div>
        <div className="text-xs text-muted-foreground">@</div>
        <div className="text-center flex-1">
          <div className="text-xs font-medium truncate">{game.home_team}</div>
          <div className="text-xl font-bold tabular-nums">
            {hasScores ? game.home_score : '-'}
          </div>
        </div>
      </div>
      {game.pays_halftime && game.halftime_home_score !== null && game.halftime_away_score !== null && (
        <div className="text-center text-xs text-muted-foreground mt-2">
          HT: {game.halftime_away_score} - {game.halftime_home_score}
        </div>
      )}
      {/* Winner display for final/live games */}
      {hasScores && (isFinal || game.status === 'in_progress') && rowNumbers.length > 0 && colNumbers.length > 0 && (() => {
        const homeDigit = game.home_score! % 10
        const awayDigit = game.away_score! % 10
        const rowIdx = rowNumbers.indexOf(homeDigit)
        const colIdx = colNumbers.indexOf(awayDigit)
        const square = rowIdx !== -1 && colIdx !== -1
          ? squares.find(s => s.row_index === rowIdx && s.col_index === colIdx)
          : null
        const winnerName = square?.participant_name ?? null
        if (!winnerName) return null
        return (
          <div className={`mt-2 pt-2 border-t text-center text-xs ${isFinal ? 'border-ledger/30' : 'border-rule'}`}>
            <span className={`inline-block px-2 py-0.5 rounded-full font-medium ${isFinal ? 'bg-ledger-tint text-ledger' : 'bg-ledger-tint text-ledger'}`}>
              {winnerName}
            </span>
          </div>
        )
      })()}
      {/* Commissioner controls on their own row, each a full-size tap target on a phone */}
      {isCommissioner && (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2">
          <PlayoffScoreEntry
            game={game}
            reverseScoring={reverseScoring}
            squares={squares}
            rowNumbers={rowNumbers}
            colNumbers={colNumbers}
            triggerClassName="min-h-11 px-4 text-sm"
          />
          <EditGameTeamsButton
            gameId={game.id}
            gameName={game.game_name}
            homeTeam={game.home_team}
            awayTeam={game.away_team}
            espnGameId={game.espn_game_id}
            triggerClassName="size-11"
          />
          {game.espn_game_id && (
            <LiveScoringControl
              gameId={game.id}
              sqPoolId={sqPoolId}
              espnGameId={game.espn_game_id}
              currentStatus={game.status}
              paysHalftime={game.pays_halftime ?? false}
              reverseScoring={reverseScoring}
              rowNumbers={rowNumbers}
              colNumbers={colNumbers}
              sport={eventType === 'march_madness' ? 'ncaab' : undefined}
            />
          )}
        </div>
      )}
    </div>
  )
}

export function PlayoffContent({
  sqPoolId,
  poolId,
  publicSlug,
  numbersLocked,
  reverseScoring,
  rowNumbers,
  colNumbers,
  mode,
  eventType = 'nfl_playoffs',
  poolStatus,
  squares: initialSquares,
  games,
  winners,
  isCommissioner,
  isSuperAdmin = false,
}: PlayoffContentProps) {
  const router = useRouter()
  const bowlSeason = isBowlSeason(eventType)
  const isCompleted = poolStatus === 'completed'

  // Local state for squares with realtime updates
  const [squares, setSquares] = useState<Square[]>(initialSquares)

  // Bowl season: scores come from ESPN on the server while the page is open.
  // Whoever's refresh did the work, the change to sq_games reaches every open
  // page over realtime; a burst (40 games loaded at once) is one page refresh.
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useScoreRefresh(sqPoolId, {
    enabled: bowlSeason && !isCompleted,
    immediate: true,
    onChanged: () => router.refresh(),
  })
  useEffect(() => {
    if (!bowlSeason) return
    const supabase = createClient()
    const channel = supabase
      .channel(`commissioner-bowl-games-${sqPoolId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sq_games', filter: `sq_pool_id=eq.${sqPoolId}` },
        () => {
          if (refreshTimer.current) clearTimeout(refreshTimer.current)
          refreshTimer.current = setTimeout(() => router.refresh(), 1500)
        }
      )
      .subscribe()
    return () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current)
      supabase.removeChannel(channel)
    }
  }, [sqPoolId, bowlSeason, router])

  // Realtime subscription for instant updates
  useEffect(() => {
    const supabase = createClient()

    const channel = supabase
      .channel(`commissioner-playoff-squares-${sqPoolId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'sq_squares',
          filter: `sq_pool_id=eq.${sqPoolId}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const newSquare = payload.new as Database['public']['Tables']['sq_squares']['Row']
            setSquares((prev) => [
              ...prev,
              {
                id: newSquare.id,
                row_index: newSquare.row_index,
                col_index: newSquare.col_index,
                participant_name: newSquare.participant_name,
                verified: newSquare.verified ?? false,
              },
            ])
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Database['public']['Tables']['sq_squares']['Row']
            setSquares((prev) =>
              prev.map((sq) =>
                sq.id === updated.id
                  ? {
                      ...sq,
                      participant_name: updated.participant_name,
                      verified: updated.verified ?? false,
                    }
                  : sq
              )
            )
          } else if (payload.eventType === 'DELETE') {
            const deleted = payload.old as { id: string }
            setSquares((prev) => prev.filter((sq) => sq.id !== deleted.id))
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [sqPoolId])

  // Sync with server data when props change (e.g., after router.refresh for non-squares data)
  useEffect(() => {
    setSquares(initialSquares)
  }, [initialSquares])

  // Game completion stats (for pool-settings complete button). A game the
  // commissioner left out never holds up completing the pool.
  const {
    total: totalGamesCount,
    final: finalGamesCount,
    allFinal: allGamesFinal,
  } = gameCounts(games)

  // Dialog states
  const [assignDialogOpen, setAssignDialogOpen] = useState(false)
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false)
  const [selectedSquare, setSelectedSquare] = useState<{
    rowIndex: number
    colIndex: number
    square: Square | null
  } | null>(null)

  // Round hierarchy for playoff mode (higher number = higher tier)
  const { roundOrder, roundHierarchy } = getRoundConfig(eventType)

  // Build winning squares map (squareId -> round)
  const gameById = new Map(games.map((g) => [g.id, g]))
  const winningSquareRounds = new Map<string, WinningRound>()

  if (numbersLocked) {
    for (const winner of winners) {
      if (winner.square_id) {
        const game = gameById.get(winner.sq_game_id)
        if (game) {
          // A halftime win takes its round's halftime color where one exists (the Super Bowl's)
          const round = winningRoundFor(game.round, winner.win_type)

          // Only set if new round is higher in hierarchy than existing
          if (round) {
            const existing = winningSquareRounds.get(winner.square_id)
            const existingRank = existing ? roundHierarchy[existing] ?? 0 : 0
            const newRank = roundHierarchy[round] ?? 0

            if (newRank > existingRank) {
              winningSquareRounds.set(winner.square_id, round)
            }
          }
        }
      }
    }
  }

  // Calculate live winning squares from in-progress games
  const liveWinningSquareIds = new Set<string>()
  if (numbersLocked && rowNumbers && colNumbers) {
    // Create a map of squares by position for quick lookup
    const squaresByPosition = new Map<string, Square>()
    for (const sq of squares) {
      squaresByPosition.set(`${sq.row_index}-${sq.col_index}`, sq)
    }

    // Check each in-progress game
    for (const game of games) {
      if (game.status !== 'in_progress' || !isIncluded(game)) continue
      if (game.home_score === null || game.away_score === null) continue

      const homeDigit = game.home_score % 10
      const awayDigit = game.away_score % 10

      // Find row/col indices that match these digits
      const homeRowIdx = rowNumbers.indexOf(homeDigit)
      const awayColIdx = colNumbers.indexOf(awayDigit)

      if (homeRowIdx !== -1 && awayColIdx !== -1) {
        // Forward scoring square
        const forwardSquare = squaresByPosition.get(`${homeRowIdx}-${awayColIdx}`)
        if (forwardSquare?.id) {
          liveWinningSquareIds.add(forwardSquare.id)
        }

        // Reverse scoring square (if enabled)
        if (reverseScoring) {
          const reverseHomeRowIdx = rowNumbers.indexOf(awayDigit)
          const reverseAwayColIdx = colNumbers.indexOf(homeDigit)
          if (reverseHomeRowIdx !== -1 && reverseAwayColIdx !== -1) {
            const reverseSquare = squaresByPosition.get(`${reverseHomeRowIdx}-${reverseAwayColIdx}`)
            if (reverseSquare?.id) {
              liveWinningSquareIds.add(reverseSquare.id)
            }
          }
        }
      }
    }
  }

  // Calculate wins by participant name with round breakdown
  // Dynamic: works for both NFL and March Madness rounds
  interface RoundWins {
    total: number
    rounds: Record<string, number>
  }
  const winsByName = new Map<string, RoundWins>()

  for (const winner of winners) {
    if (winner.winner_name) {
      const current = winsByName.get(winner.winner_name) ?? {
        total: 0,
        rounds: {},
      }

      current.total++

      // Get the round from the game
      const game = gameById.get(winner.sq_game_id)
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

  // Games in a round this pool type does not list still get shown, under
  // "Other games": a game must never silently disappear from the page.
  const otherGames = games.filter((g) => !roundOrder.includes(g.round))

  // Group games by round
  const gamesByRound = games.reduce(
    (acc, game) => {
      const round = game.round
      if (!acc[round]) acc[round] = []
      acc[round].push(game)
      return acc
    },
    {} as Record<string, SqGame[]>
  )

  const handleSquareClick = (rowIndex: number, colIndex: number, square: Square | null) => {
    if (!isCommissioner || isCompleted) return
    setSelectedSquare({ rowIndex, colIndex, square })
    setAssignDialogOpen(true)
  }

  const handleDialogClose = () => {
    setAssignDialogOpen(false)
    setSelectedSquare(null)
  }

  // Resolve the selected square from live realtime state (not the click-time
  // snapshot) so the assign dialog can detect concurrent edits
  const liveSelectedSquare = selectedSquare
    ? squares.find(
        (sq) =>
          sq.row_index === selectedSquare.rowIndex &&
          sq.col_index === selectedSquare.colIndex
      ) ?? null
    : null

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-4">
        {/* Main content - Grid */}
        {/* min-w-0: keep the wide squares grid scrolling inside its column instead of stretching the page */}
        <div className="lg:col-span-3 space-y-6 min-w-0">
          {/* Grid */}
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-lg">Squares Grid</CardTitle>
                  <CardDescription>
                    {numbersLocked
                      ? 'Numbers have been revealed!'
                      : 'Assign squares before locking numbers'}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <SquaresGrid
                sqPoolId={sqPoolId}
                squares={squares}
                rowNumbers={rowNumbers}
                colNumbers={colNumbers}
                numbersLocked={numbersLocked}
                isCommissioner={isCommissioner}
                winningSquareRounds={winningSquareRounds}
                liveWinningSquareIds={liveWinningSquareIds}
                homeTeamLabel="Home"
                awayTeamLabel="Away"
                legendMode={
                  eventType === 'march_madness'
                    ? 'march_madness'
                    : bowlSeason
                      ? postseasonKind(games) === 'bowl_season'
                        ? 'bowl_season'
                        : 'cfp'
                      : 'full_playoff'
                }
                onSquareClick={handleSquareClick}
              />
            </CardContent>
          </Card>

          {/* Participant Summary - Commissioner only */}
          {isCommissioner && (
            <ParticipantSummaryPanel sqPoolId={sqPoolId} />
          )}

          {/* Bowl season: the full list by date, before and after numbers are locked,
              including when there are no games yet */}
          {bowlSeason && (
            <BowlSeasonGames
              sqPoolId={sqPoolId}
              games={games}
              canManage={isCommissioner && !isCompleted}
              numbersLocked={numbersLocked}
              reverseScoring={reverseScoring}
              squares={squares}
              rowNumbers={rowNumbers}
              colNumbers={colNumbers}
            />
          )}

          {/* Games List - only show after numbers locked */}
          {!bowlSeason && numbersLocked && games.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-lg">Games</CardTitle>
                <CardDescription>
                  {games.length} playoff games
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* ESPN load button for March Madness squares with TBD teams */}
                {isCommissioner && eventType === 'march_madness' && games.some(g => g.round === 'mm_r64' && g.home_team === 'TBD') && (
                  <EspnLoadSquaresButton sqPoolId={sqPoolId} poolId={poolId} className="w-full" />
                )}
                {roundOrder.map((round) => {
                  const roundGames = gamesByRound[round]
                  if (!roundGames || roundGames.length === 0) return null

                  return (
                    <div key={round}>
                      <div className="text-sm font-medium text-muted-foreground uppercase tracking-wide mb-3">
                        {getRoundLabelFromConfig(eventType, round)}
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {roundGames.map((game) => (
                          <SimplePlayoffGameCard
                            key={game.id}
                            game={game}
                            isCommissioner={isCommissioner && !isCompleted}
                            sqPoolId={sqPoolId}
                            reverseScoring={reverseScoring}
                            squares={squares}
                            rowNumbers={rowNumbers ?? []}
                            colNumbers={colNumbers ?? []}
                            eventType={eventType}
                          />
                        ))}
                      </div>
                    </div>
                  )
                })}

                {otherGames.length > 0 && (
                  <div>
                    <div className="text-sm font-medium text-muted-foreground uppercase tracking-wide mb-3">
                      Other games
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {otherGames.map((game) => (
                        <SimplePlayoffGameCard
                          key={game.id}
                          game={game}
                          isCommissioner={isCommissioner && !isCompleted}
                          sqPoolId={sqPoolId}
                          reverseScoring={reverseScoring}
                          squares={squares}
                          rowNumbers={rowNumbers ?? []}
                          colNumbers={colNumbers ?? []}
                          eventType={eventType}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Commissioner Settings */}
          {isCommissioner && (
            <PoolSettings
              sqPoolId={sqPoolId}
              poolId={poolId}
              publicSlug={publicSlug}
              numbersLocked={numbersLocked}
              reverseScoring={reverseScoring}
              mode={mode}
              eventType={eventType}
              games={games}
              scoringMode={null}
              poolStatus={poolStatus}
              onBulkAssignClick={() => setBulkDialogOpen(true)}
              isSuperAdmin={isSuperAdmin}
              allGamesFinal={allGamesFinal}
              finalGamesCount={finalGamesCount}
              totalGamesCount={totalGamesCount}
              anyGameStarted={games.some((g) => g.status === 'in_progress' || g.status === 'final')}
            />
          )}

          {/* Winners List */}
          {numbersLocked && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Winners</CardTitle>
              </CardHeader>
              <CardContent>
                {leaderboardEntries.length > 0 ? (
                  <div className="space-y-1">
                    {leaderboardEntries.map((entry) => (
                      <div
                        key={entry.name}
                        className="flex items-center justify-between text-sm px-2 py-1.5 rounded hover:bg-muted/50"
                      >
                        <span className="truncate">{entry.name}</span>
                        <span className="text-xs text-muted-foreground ml-2 whitespace-nowrap">
                          {formatRoundWinsFromConfig(eventType, entry.rounds)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground text-center py-4">
                    No winners yet
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {/* Pool Info for non-commissioners */}
          {!isCommissioner && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Pool Info</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Reverse Scoring</span>
                  <span>{reverseScoring ? 'Yes' : 'No'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Numbers</span>
                  <span>{numbersLocked ? 'Locked' : 'Pending'}</span>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Assign Name Dialog */}
      {selectedSquare && (
        <AssignNameDialog
          open={assignDialogOpen}
          onOpenChange={handleDialogClose}
          sqPoolId={sqPoolId}
          rowIndex={selectedSquare.rowIndex}
          colIndex={selectedSquare.colIndex}
          currentName={liveSelectedSquare?.participant_name ?? null}
          currentVerified={liveSelectedSquare?.verified ?? false}
          squareId={liveSelectedSquare?.id ?? null}
          onSaved={() => {}}
          numbersLocked={numbersLocked}
        />
      )}

      {/* Bulk Assign Dialog */}
      <BulkAssignDialog
        open={bulkDialogOpen}
        onOpenChange={setBulkDialogOpen}
        sqPoolId={sqPoolId}
        existingSquares={squares.map((s) => ({
          row_index: s.row_index,
          col_index: s.col_index,
          participant_name: s.participant_name,
        }))}
        onComplete={() => {}}
      />
    </div>
  )
}
