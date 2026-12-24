'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { Square } from './squares-grid'
import { replaceGameWinners } from '@/lib/squares/winners'
import { computeGameWinners } from '@/lib/squares/game-winners'
import { type GridSize } from '@/lib/squares/grid-size'
import { validateScoreValue, validateStageProgression } from '@/lib/squares'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

export interface ScoreEntryGame {
  id: string
  game_name: string
  home_team: string
  away_team: string
  home_score: number | null
  away_score: number | null
  halftime_home_score: number | null
  halftime_away_score: number | null
  status: string | null
  pays_halftime: boolean | null
}

/**
 * Manual score entry for one game of a multi-game pool (playoffs, March Madness,
 * bowl season). Whether the game takes a halftime score follows the game's own
 * pays_halftime switch.
 */
export function PlayoffScoreEntry({
  game,
  reverseScoring,
  squares,
  rowNumbers,
  colNumbers,
  gridSize,
  triggerClassName = 'h-6 text-xs',
}: {
  game: ScoreEntryGame
  reverseScoring: boolean
  squares: Square[]
  rowNumbers: number[]
  colNumbers: number[]
  gridSize: GridSize
  triggerClassName?: string
}) {
  const router = useRouter()
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [finalHome, setFinalHome] = useState(game.home_score?.toString() ?? '')
  const [finalAway, setFinalAway] = useState(game.away_score?.toString() ?? '')
  const [halfHome, setHalfHome] = useState(game.halftime_home_score?.toString() ?? '')
  const [halfAway, setHalfAway] = useState(game.halftime_away_score?.toString() ?? '')
  const [status, setStatus] = useState(game.status ?? 'scheduled')

  const paysHalftime = game.pays_halftime === true
  const isFinal = game.status === 'final'

  const handleOpen = () => {
    setFinalHome(game.home_score?.toString() ?? '')
    setFinalAway(game.away_score?.toString() ?? '')
    setHalfHome(game.halftime_home_score?.toString() ?? '')
    setHalfAway(game.halftime_away_score?.toString() ?? '')
    setStatus(game.status ?? 'scheduled')
    setError(null)
    setIsOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    // Validate entered scores before writing anything
    const scoreFields: Array<[string, string]> = [
      [finalHome, `${game.home_team ?? 'Home'} final score`],
      [finalAway, `${game.away_team ?? 'Away'} final score`],
      ...(paysHalftime
        ? ([
            [halfHome, `${game.home_team ?? 'Home'} halftime score`],
            [halfAway, `${game.away_team ?? 'Away'} halftime score`],
          ] as Array<[string, string]>)
        : []),
    ]
    for (const [value, label] of scoreFields) {
      if (value === '') continue
      const result = validateScoreValue(parseInt(value, 10), label)
      if (!result.isValid) {
        setError(result.error)
        return
      }
    }

    // Cumulative scores: halftime cannot exceed final
    if (paysHalftime && halfHome !== '' && halfAway !== '' && finalHome !== '' && finalAway !== '') {
      const progression = validateStageProgression([
        { label: 'Halftime', home: parseInt(halfHome, 10), away: parseInt(halfAway, 10) },
        { label: 'Final', home: parseInt(finalHome, 10), away: parseInt(finalAway, 10) },
      ])
      if (!progression.isValid) {
        setError(progression.error)
        return
      }
    }

    setIsLoading(true)

    const supabase = createClient()

    // Build updates
    const updates: Record<string, unknown> = {
      status,
      home_score: finalHome !== '' ? parseInt(finalHome, 10) : null,
      away_score: finalAway !== '' ? parseInt(finalAway, 10) : null,
    }

    // Halftime scores, for a game that pays halftime
    if (paysHalftime) {
      updates.halftime_home_score = halfHome !== '' ? parseInt(halfHome, 10) : null
      updates.halftime_away_score = halfAway !== '' ? parseInt(halfAway, 10) : null
    }

    const { error: updateError } = await supabase
      .from('sq_games')
      .update(updates)
      .eq('id', game.id)

    if (updateError) {
      setError(updateError.message)
      setIsLoading(false)
      return
    }

    // Recompute the full winner set and replace atomically (single transaction).
    // A same-digit score with reverse scoring on is two wins for the one square.
    const winners = computeGameWinners({
      squares,
      rowNumbers,
      colNumbers,
      gridSize,
      reverseScoring,
      halftime:
        paysHalftime && halfHome !== '' && halfAway !== ''
          ? { home: parseInt(halfHome, 10), away: parseInt(halfAway, 10) }
          : null,
      final:
        status === 'final' && finalHome !== '' && finalAway !== ''
          ? { home: parseInt(finalHome, 10), away: parseInt(finalAway, 10) }
          : null,
    })

    const { error: winnersError } = await replaceGameWinners(supabase, game.id, winners)
    if (winnersError) {
      setError(winnersError.message)
      setIsLoading(false)
      return
    }

    setIsLoading(false)
    setIsOpen(false)
    router.refresh()
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" onClick={handleOpen} className={triggerClassName}>
          {isFinal ? 'Edit' : 'Score'}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Enter Score</DialogTitle>
          <DialogDescription>
            {game.game_name} - {game.away_team} @ {game.home_team}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <div className="space-y-4 py-4">
            {/* Halftime, for a game that pays it */}
            {paysHalftime && (
              <div>
                <Label className="text-sm font-medium mb-2 block">Halftime Score</Label>
                <div className="grid grid-cols-3 gap-2 items-center">
                  <div className="text-center">
                    <div className="text-xs text-muted-foreground mb-1 truncate">{game.away_team}</div>
                    <Input
                      type="number"
                      min="0"
                      value={halfAway}
                      onChange={(e) => setHalfAway(e.target.value)}
                      className="text-center"
                    />
                  </div>
                  <div className="text-center text-muted-foreground text-sm pt-5">-</div>
                  <div className="text-center">
                    <div className="text-xs text-muted-foreground mb-1 truncate">{game.home_team}</div>
                    <Input
                      type="number"
                      min="0"
                      value={halfHome}
                      onChange={(e) => setHalfHome(e.target.value)}
                      className="text-center"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Final Score */}
            <div>
              <Label className="text-sm font-medium mb-2 block">Final Score</Label>
              <div className="grid grid-cols-3 gap-2 items-center">
                <div className="text-center">
                  <div className="text-xs text-muted-foreground mb-1 truncate">{game.away_team}</div>
                  <Input
                    type="number"
                    min="0"
                    value={finalAway}
                    onChange={(e) => setFinalAway(e.target.value)}
                    className="text-center text-lg font-bold"
                  />
                </div>
                <div className="text-center text-muted-foreground pt-5">-</div>
                <div className="text-center">
                  <div className="text-xs text-muted-foreground mb-1 truncate">{game.home_team}</div>
                  <Input
                    type="number"
                    min="0"
                    value={finalHome}
                    onChange={(e) => setFinalHome(e.target.value)}
                    className="text-center text-lg font-bold"
                  />
                </div>
              </div>
            </div>

            {/* Status */}
            <div className="space-y-2">
              <Label>Game Status</Label>
              <div className="grid grid-cols-3 gap-2">
                <Button
                  type="button"
                  variant={status === 'scheduled' ? 'default' : 'outline'}
                  onClick={() => setStatus('scheduled')}
                  size="sm"
                >
                  Scheduled
                </Button>
                <Button
                  type="button"
                  variant={status === 'in_progress' ? 'default' : 'outline'}
                  onClick={() => setStatus('in_progress')}
                  className={status === 'in_progress' ? 'bg-stamp text-paper hover:bg-stamp/90' : ''}
                  size="sm"
                >
                  In Progress
                </Button>
                <Button
                  type="button"
                  variant={status === 'final' ? 'default' : 'outline'}
                  onClick={() => setStatus('final')}
                  size="sm"
                >
                  Final
                </Button>
              </div>
            </div>

            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setIsOpen(false)} disabled={isLoading}>
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading}>
              {isLoading ? 'Saving...' : 'Save Score'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
