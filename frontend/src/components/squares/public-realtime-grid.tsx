'use client'

import { useEffect, useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { usePageFreshness } from '@/hooks/use-page-freshness'
import { createClient, type RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { SquaresGrid, type Square, type LegendMode } from './squares-grid'
import { PublicParticipantList } from './public-participant-list'
import { Stamp } from '@/components/brand/stamp'
import { sheetHeadingClass } from '@/components/brand/public-shell'
import { buildWinningRoundsMap } from '@/lib/squares'
import type { Winner, Game } from '@/lib/squares'
import { onPoolGameRows } from '@/lib/squares/realtime-filter'

interface PublicRealtimeGridProps {
  sqPoolId: string
  initialSquares: Square[]
  initialGames: Game[]
  initialWinners: Winner[]
  rowNumbers: number[] | null
  colNumbers: number[] | null
  numbersLocked: boolean
  reverseScoring: boolean
  homeTeamLabel: string
  awayTeamLabel: string
  legendMode: LegendMode
}

// Create anonymous client for realtime
function createAnonClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
}

export function PublicRealtimeGrid({
  sqPoolId,
  initialSquares,
  initialGames,
  initialWinners,
  rowNumbers,
  colNumbers,
  numbersLocked,
  reverseScoring,
  homeTeamLabel,
  awayTeamLabel,
  legendMode,
}: PublicRealtimeGridProps) {
  const router = useRouter()
  const { onChannelStatus, forgetChannel } = usePageFreshness()
  const [squares, setSquares] = useState<Square[]>(initialSquares)
  const [games, setGames] = useState<Game[]>(initialGames ?? [])
  const [winners, setWinners] = useState<Winner[]>(initialWinners ?? [])
  const [selectedParticipantName, setSelectedParticipantName] = useState<string | null>(null)

  // A fresh server render (router.refresh) replaces what realtime had patched:
  // the server's copy is the truth, and it is how a newly added game arrives.
  const [serverData, setServerData] = useState({ initialSquares, initialGames, initialWinners })
  if (
    serverData.initialSquares !== initialSquares ||
    serverData.initialGames !== initialGames ||
    serverData.initialWinners !== initialWinners
  ) {
    setServerData({ initialSquares, initialGames, initialWinners })
    setSquares(initialSquares)
    setGames(initialGames ?? [])
    setWinners(initialWinners ?? [])
  }

  // Game IDs for this pool: the winners subscription is filtered to them (sq_winners
  // has no sq_pool_id column), on the server for up to 100 games and here always.
  // Keyed on the ids themselves, so a page refresh that brings the same games
  // keeps the channel open.
  const gameIdsKey = useMemo(() => initialGames.map((g) => g.id).sort().join(','), [initialGames])
  const gameIdList = useMemo(() => (gameIdsKey ? gameIdsKey.split(',') : []), [gameIdsKey])
  const gameIds = useMemo(() => new Set(gameIdList), [gameIdList])

  // Winning square highlights, recomputed whenever winners change
  const winningSquareRounds = useMemo(
    () => buildWinningRoundsMap(winners, games),
    [winners, games]
  )

  // Calculate live winning squares from in-progress games
  const liveWinningSquareIds = useMemo(() => {
    if (!numbersLocked || !rowNumbers || !colNumbers) return new Set<string>()

    const liveIds = new Set<string>()

    // Create a map of squares by position for quick lookup
    const squaresByPosition = new Map<string, Square>()
    for (const sq of squares) {
      squaresByPosition.set(`${sq.row_index}-${sq.col_index}`, sq)
    }

    // Check each in-progress game
    for (const game of games) {
      if (game.status !== 'in_progress') continue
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
          liveIds.add(forwardSquare.id)
        }

        // Reverse scoring square (if enabled)
        if (reverseScoring) {
          const reverseHomeRowIdx = rowNumbers.indexOf(awayDigit)
          const reverseAwayColIdx = colNumbers.indexOf(homeDigit)
          if (reverseHomeRowIdx !== -1 && reverseAwayColIdx !== -1) {
            const reverseSquare = squaresByPosition.get(`${reverseHomeRowIdx}-${reverseAwayColIdx}`)
            if (reverseSquare?.id) {
              liveIds.add(reverseSquare.id)
            }
          }
        }
      }
    }

    return liveIds
  }, [squares, games, numbersLocked, rowNumbers, colNumbers, reverseScoring])

  // Subscribe to pool changes (for numbers_locked updates)
  useEffect(() => {
    // Only subscribe if numbers aren't locked yet
    if (numbersLocked) return

    const supabase = createAnonClient()

    const channel = supabase
      .channel(`public-pool-${sqPoolId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'sq_pools',
          filter: `id=eq.${sqPoolId}`,
        },
        (payload) => {
          const updated = payload.new as Database['public']['Tables']['sq_pools']['Row']
          // If numbers just got locked, refresh the page to get all the new data
          if (updated.numbers_locked) {
            router.refresh()
          }
        }
      )
      .subscribe((status) => onChannelStatus('pool', status))

    return () => {
      forgetChannel('pool')
      supabase.removeChannel(channel)
    }
  }, [sqPoolId, numbersLocked, router, onChannelStatus, forgetChannel])

  // Subscribe to squares changes
  useEffect(() => {
    const supabase = createAnonClient()

    const channel = supabase
      .channel(`public-squares-${sqPoolId}`)
      .on(
        'postgres_changes',
        {
          event: '*', // Listen to INSERT, UPDATE, DELETE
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
                verified: false, // Public view never shows verified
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
      .subscribe((status) => onChannelStatus('squares', status))

    return () => {
      forgetChannel('squares')
      supabase.removeChannel(channel)
    }
  }, [sqPoolId, onChannelStatus, forgetChannel])

  // Subscribe to game updates (for live score tracking)
  useEffect(() => {
    if (!numbersLocked) return

    const supabase = createAnonClient()

    const channel = supabase
      .channel(`public-games-grid-${sqPoolId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'sq_games',
          filter: `sq_pool_id=eq.${sqPoolId}`,
        },
        (payload) => {
          const updated = payload.new as Database['public']['Tables']['sq_games']['Row']
          setGames((prev) =>
            prev.map((g) =>
              g.id === updated.id
                ? {
                    ...g,
                    home_score: updated.home_score,
                    away_score: updated.away_score,
                    status: updated.status,
                  }
                : g
            )
          )
        }
      )
      .subscribe((status) => onChannelStatus('games', status))

    return () => {
      forgetChannel('games')
      supabase.removeChannel(channel)
    }
  }, [sqPoolId, numbersLocked, onChannelStatus, forgetChannel])

  // Subscribe to winners changes and patch state directly - avoids a full
  // router.refresh() for every viewer each time winners are recorded
  useEffect(() => {
    // No games yet means no winners to listen for. A game added later shows once the
    // page is loaded again (a reload, or the page catching up after the tab was away)
    if (!numbersLocked || gameIdList.length === 0) return

    const supabase = createAnonClient()

    const channel = onPoolGameRows(
      supabase.channel(`public-winners-grid-${sqPoolId}`),
      'sq_winners',
      gameIdList,
      (payload: RealtimePostgresChangesPayload<Database['public']['Tables']['sq_winners']['Row']>) => {
        if (payload.eventType === 'INSERT') {
          const newWinner = payload.new as Database['public']['Tables']['sq_winners']['Row']
          if (!gameIds.has(newWinner.sq_game_id)) return
          setWinners((prev) =>
            prev.some((w) => w.id === newWinner.id) ? prev : [...prev, newWinner]
          )
        } else if (payload.eventType === 'UPDATE') {
          const updated = payload.new as Database['public']['Tables']['sq_winners']['Row']
          if (!gameIds.has(updated.sq_game_id)) return
          setWinners((prev) =>
            prev.map((w) => (w.id === updated.id ? { ...w, ...updated } : w))
          )
        } else if (payload.eventType === 'DELETE') {
          // DELETE payloads only carry the primary key; ids from other
          // pools simply won't match anything in state
          const deleted = payload.old as { id: string }
          setWinners((prev) => prev.filter((w) => w.id !== deleted.id))
        }
      }
    ).subscribe((status) => onChannelStatus('winners', status))

    return () => {
      forgetChannel('winners')
      supabase.removeChannel(channel)
    }
  }, [sqPoolId, numbersLocked, gameIdList, gameIds, onChannelStatus, forgetChannel])

  // Final winner banner (single-game modes record score_change_final/hybrid_final)
  const firstGame = games[0] ?? null
  const finalWinner = winners.find(
    (w) => w.win_type === 'score_change_final' || w.win_type === 'hybrid_final'
  )
  const finalReverseWinner = winners.find(
    (w) => w.win_type === 'score_change_final_reverse' || w.win_type === 'hybrid_final_reverse'
  )
  const showFinalBanner =
    numbersLocked &&
    firstGame?.status === 'final' &&
    Boolean(finalWinner || finalReverseWinner)

  return (
    <>
      {/* Once the game is final, the result leads the page */}
      {showFinalBanner && (
        <section
          aria-label="Final result"
          className="rounded-md border border-rule bg-paper px-5 py-6 shadow-sheet sm:px-8 sm:py-8"
        >
          <div className="flex items-start justify-between gap-4">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
              Final winner{reverseScoring ? 's' : ''}
            </p>
            <Stamp className="text-2xl" tilt={-4}>Final</Stamp>
          </div>
          <div className="mt-2 flex flex-wrap items-end gap-x-12 gap-y-5">
            {finalWinner && (
              <div>
                {reverseScoring && (
                  <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">Forward</p>
                )}
                <p className="font-display text-[clamp(2.75rem,11vw,5rem)] leading-[0.9]">
                  <span className="hl-swipe hl-green">{finalWinner.winner_name || 'Unclaimed'}</span>
                </p>
              </div>
            )}
            {reverseScoring && finalReverseWinner && (
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">Reverse</p>
                <p className="font-display text-[clamp(2.75rem,11vw,5rem)] leading-[0.9]">
                  <span className="hl-swipe hl-pink">{finalReverseWinner.winner_name || 'Unclaimed'}</span>
                </p>
              </div>
            )}
          </div>
          {firstGame && firstGame.away_score !== null && firstGame.home_score !== null && (
            <p className="mt-6 flex flex-wrap items-baseline gap-x-3 border-t border-rule pt-4 text-ink-muted">
              <span className="text-sm font-semibold uppercase tracking-[0.06em]">{awayTeamLabel}</span>
              <span className="numeral text-3xl text-ink">{firstGame.away_score}</span>
              <span aria-hidden="true">–</span>
              <span className="numeral text-3xl text-ink">{firstGame.home_score}</span>
              <span className="text-sm font-semibold uppercase tracking-[0.06em]">{homeTeamLabel}</span>
            </p>
          )}
        </section>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className={sheetHeadingClass}>The grid</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <PublicParticipantList
              squares={squares}
              selectedParticipantName={selectedParticipantName}
              onSelectParticipant={setSelectedParticipantName}
            />
            <SquaresGrid
              sqPoolId={sqPoolId}
              squares={squares}
              rowNumbers={rowNumbers}
              colNumbers={colNumbers}
              numbersLocked={numbersLocked}
              isCommissioner={false}
              winningSquareRounds={winningSquareRounds}
              liveWinningSquareIds={liveWinningSquareIds}
              homeTeamLabel={homeTeamLabel}
              awayTeamLabel={awayTeamLabel}
              legendMode={legendMode}
              controlledParticipantName={selectedParticipantName}
              onParticipantSelect={setSelectedParticipantName}
            />
          </div>
        </CardContent>
      </Card>
    </>
  )
}
