'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Globe } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { gameCounts, hasKickedOff, isIncluded } from '@/lib/squares/bowl-season'
import { BowlGameDays, BowlGameSummary, type BowlGrid, type BowlListGame } from './bowl-game-list'
import { EditGameTeamsButton } from './edit-game-teams-button'
import { PlayoffScoreEntry } from './playoff-score-entry'
import type { Square } from './squares-grid'

export interface BowlSeasonGame extends BowlListGame {
  display_order: number | null
  espn_game_id: string | null
}

interface BowlSeasonGamesProps {
  sqPoolId: string
  games: BowlSeasonGame[]
  /** Commissioner on a pool that is not completed */
  canManage: boolean
  numbersLocked: boolean
  reverseScoring: boolean
  squares: Square[]
  rowNumbers: number[] | null
  colNumbers: number[] | null
}

/**
 * The commissioner's list of a bowl-season pool's games: grouped by day with
 * kickoff in Central time, every game shown (left-out ones dimmed, never
 * dropped), and each game's two switches, which lock at kickoff.
 */
export function BowlSeasonGames({
  sqPoolId,
  games,
  canManage,
  numbersLocked,
  reverseScoring,
  squares,
  rowNumbers,
  colNumbers,
}: BowlSeasonGamesProps) {
  const router = useRouter()
  const [isLoading, setIsLoading] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Re-check "has it kicked off" as time passes, so switches lock without a reload
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])

  const counts = gameCounts(games)
  const grid: BowlGrid = { squares, rowNumbers, colNumbers, reverseScoring, numbersLocked }

  const loadGames = async () => {
    setIsLoading(true)
    setMessage(null)
    try {
      const response = await fetch('/api/squares/bowl-games', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sqPoolId }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setMessage({ type: 'error', text: data.error || 'Could not load the games.' })
      } else {
        setMessage({ type: 'success', text: data.message ?? 'Games loaded.' })
        router.refresh()
      }
    } catch {
      setMessage({ type: 'error', text: 'Network error. Check your connection and try again.' })
    } finally {
      setIsLoading(false)
    }
  }

  const summary =
    games.length === 0
      ? 'No games yet'
      : [
          `${counts.total} game${counts.total === 1 ? '' : 's'}`,
          counts.final > 0 ? `${counts.final} final` : null,
          counts.excluded > 0 ? `${counts.excluded} left out` : null,
        ]
          .filter(Boolean)
          .join(' · ')

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-lg">Games</CardTitle>
        <CardDescription>{summary}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {games.length === 0 && (
          <p className="text-sm text-muted-foreground">
            The bowl games and playoff games will be added here before the season kicks off.
            {canManage ? ' You can assign squares and share the pool link in the meantime.' : ''}
          </p>
        )}

        {canManage && (
          <div className="space-y-2">
            <Button variant="outline" onClick={loadGames} disabled={isLoading} className="min-h-11 w-full gap-2 sm:w-auto">
              <Globe className={cn('size-4', isLoading && 'animate-spin')} />
              {isLoading
                ? 'Loading games from ESPN...'
                : games.length === 0
                  ? 'Load games from ESPN'
                  : 'Update games from ESPN'}
            </Button>
            {message && (
              <p role="status" className={cn('text-sm', message.type === 'error' ? 'text-destructive' : 'text-ledger')}>
                {message.text}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              {games.length === 0
                ? 'This adds every bowl and playoff game of the season. You can leave games out afterwards.'
                : 'Run it again as playoff teams are announced. Scores update on their own once games start. Until a game kicks off you can leave it out or change whether it also pays halftime.'}
            </p>
          </div>
        )}

        <BowlGameDays
          games={games}
          renderGame={(game) => (
            <div className="space-y-2">
              <BowlGameSummary game={game} grid={grid} />
              {canManage && (
                <GameControls
                  game={game}
                  locked={hasKickedOff(game, now)}
                  numbersLocked={numbersLocked}
                  reverseScoring={reverseScoring}
                  squares={squares}
                  rowNumbers={rowNumbers}
                  colNumbers={colNumbers}
                />
              )}
            </div>
          )}
        />
      </CardContent>
    </Card>
  )
}

const HALFTIME_CHOICES = [
  { value: false, label: 'Final only' },
  { value: true, label: 'Final + half' },
] as const

function GameControls({
  game,
  locked,
  numbersLocked,
  reverseScoring,
  squares,
  rowNumbers,
  colNumbers,
}: {
  game: BowlSeasonGame
  /** Kicked off: the two switches can no longer change */
  locked: boolean
  numbersLocked: boolean
  reverseScoring: boolean
  squares: Square[]
  rowNumbers: number[] | null
  colNumbers: number[] | null
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const included = isIncluded(game)
  const paysHalftime = game.pays_halftime === true
  const numbersReady = numbersLocked && rowNumbers?.length === 10 && colNumbers?.length === 10

  const save = async (change: { included?: boolean; paysHalftime?: boolean }) => {
    setSaving(true)
    setError(null)
    try {
      const response = await fetch('/api/squares/bowl-games', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId: game.id, ...change }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) setError(data.error || 'Could not save that change.')
      router.refresh()
    } catch {
      setError('Network error. That change was not saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <Switch
            checked={included}
            disabled={locked || saving}
            onCheckedChange={(checked) => save({ included: checked })}
            aria-label={`${game.game_name}: count this game`}
          />
          <span>{included ? 'Counts' : 'Left out'}</span>
        </label>

        <div
          role="group"
          aria-label={`${game.game_name}: what this game pays`}
          className="flex items-stretch rounded-md border border-field bg-paper p-0.5"
        >
          {HALFTIME_CHOICES.map((option) => (
            <button
              key={option.label}
              type="button"
              disabled={locked || saving || !included}
              aria-pressed={paysHalftime === option.value}
              onClick={() => {
                if (paysHalftime !== option.value) save({ paysHalftime: option.value })
              }}
              className={cn(
                'min-h-10 rounded-sm px-3 text-sm font-semibold disabled:cursor-not-allowed',
                paysHalftime === option.value ? 'bg-primary text-primary-foreground' : 'text-ink-muted',
                (locked || !included) && paysHalftime !== option.value && 'opacity-50'
              )}
            >
              {option.label}
            </button>
          ))}
        </div>

        {included && numbersReady && (
          <PlayoffScoreEntry
            game={game}
            reverseScoring={reverseScoring}
            squares={squares}
            rowNumbers={rowNumbers!}
            colNumbers={colNumbers!}
            triggerClassName="min-h-11 px-4 text-sm"
          />
        )}
        {!locked && (
          <EditGameTeamsButton
            gameId={game.id}
            gameName={game.game_name}
            homeTeam={game.home_team}
            awayTeam={game.away_team}
            espnGameId={game.espn_game_id}
            triggerClassName="size-11"
          />
        )}

        {locked && <span className="text-xs text-ink-muted">Locked at kickoff</span>}
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  )
}
