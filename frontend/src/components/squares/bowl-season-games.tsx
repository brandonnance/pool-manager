'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Globe } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { type GridSize } from '@/lib/squares/grid-size'
import { cn } from '@/lib/utils'
import { gameCounts, hasKickedOff, hasTbdTeam, isIncluded, type LoadScope } from '@/lib/squares/bowl-season'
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
  gridSize: GridSize
}

/** The two ways to load games, the playoff first: it is the default. */
const LOAD_CHOICES: Array<{ scope: LoadScope; label: string; detail: string }> = [
  {
    scope: 'playoff',
    label: 'Playoff games only',
    detail: 'The 11 College Football Playoff games. The championship also has a halftime winner.',
  },
  {
    scope: 'all',
    label: 'Every bowl and the playoff',
    detail: 'Every bowl game as well. Each game is won on the final score only.',
  },
]

/**
 * The commissioner's list of a college postseason pool's games: grouped by day with
 * kickoff in the viewer's time, every game shown (left-out ones dimmed, never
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
  gridSize,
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

  // What "load" adds. Until the commissioner picks, a pool stays what it is:
  // one that already has bowls keeps getting bowls, any other gets the playoff.
  const [chosenScope, setChosenScope] = useState<LoadScope | null>(null)
  const hasBowls = games.some((g) => g.round === 'cfb_bowl')
  const scope: LoadScope = chosenScope ?? (hasBowls ? 'all' : 'playoff')

  const counts = gameCounts(games)
  const grid: BowlGrid = { squares, rowNumbers, colNumbers, gridSize, reverseScoring, numbersLocked }

  const loadGames = async () => {
    setIsLoading(true)
    setMessage(null)
    try {
      const response = await fetch('/api/squares/bowl-games', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sqPoolId, scope }),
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
            The games will be added here before the first kickoff.
            {canManage ? ' You can assign squares and share the pool link in the meantime.' : ''}
          </p>
        )}

        {canManage && (
          <div className="space-y-2">
            <fieldset
              role="radiogroup"
              aria-label="Which games to load"
              disabled={isLoading}
              className="grid gap-2 sm:grid-cols-2"
            >
              {LOAD_CHOICES.map((choice) => (
                <label
                  key={choice.scope}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-start gap-3 rounded-md border p-3',
                    scope === choice.scope ? 'border-primary bg-primary/5' : 'border-field bg-paper'
                  )}
                >
                  <input
                    type="radio"
                    name={`load-scope-${sqPoolId}`}
                    className="mt-0.5 size-4 shrink-0 accent-primary"
                    checked={scope === choice.scope}
                    onChange={() => setChosenScope(choice.scope)}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">{choice.label}</span>
                    <span className="block text-xs text-ink-muted">{choice.detail}</span>
                  </span>
                </label>
              ))}
            </fieldset>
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
                ? 'You can leave a game out afterwards, and change whether halftime counts until it kicks off.'
                : scope === 'playoff' && hasBowls
                  ? 'The bowls already in this pool stay. To drop one, switch it to Left out.'
                  : scope === 'all' && !hasBowls
                    ? 'This adds every bowl game to the pool. The playoff games already here keep their settings.'
                    : 'Playoff teams fill in on their own as they are announced; run this to bring them in sooner. Scores update on their own once games start. Until a game kicks off you can leave it out or change whether halftime counts.'}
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
                  gridSize={gridSize}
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
  gridSize,
}: {
  game: BowlSeasonGame
  /** Kicked off: the two switches can no longer change */
  locked: boolean
  numbersLocked: boolean
  reverseScoring: boolean
  squares: Square[]
  rowNumbers: number[] | null
  colNumbers: number[] | null
  gridSize: GridSize
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const included = isIncluded(game)
  const paysHalftime = game.pays_halftime === true
  const numbersReady = numbersLocked && rowNumbers?.length === 10 && colNumbers?.length === 10
  // A game still waiting for a team is a placeholder: it cannot be scored
  const teamsUnknown = hasTbdTeam(game)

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
          aria-label={`${game.game_name}: which scores count`}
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

        {included && numbersReady && !teamsUnknown && (
          <PlayoffScoreEntry
            game={game}
            reverseScoring={reverseScoring}
            squares={squares}
            rowNumbers={rowNumbers!}
            colNumbers={colNumbers!}
            gridSize={gridSize}
            triggerClassName="min-h-11 px-4 text-sm"
          />
        )}
        {/* Teams can be typed in until kickoff, and after it for a game still marked TBD */}
        {(!locked || teamsUnknown) && (
          <EditGameTeamsButton
            gameId={game.id}
            gameName={game.game_name}
            homeTeam={game.home_team}
            awayTeam={game.away_team}
            espnGameId={game.espn_game_id}
            triggerClassName="size-11"
          />
        )}

        {included && numbersReady && teamsUnknown && (
          <span className="text-xs text-ink-muted">Can be scored once both teams are set</span>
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
