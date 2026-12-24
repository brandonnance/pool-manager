'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { type Square } from '../squares-grid'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { replaceGameWinners, type WinnerInsert } from '@/lib/squares/winners'
import { addScoreChange, markGameFinal, reopenGame } from '@/lib/squares/score-changes'
import { cn } from '@/lib/utils'
import { winnersForScore } from '@/lib/squares/game-winners'
import { type GridSize } from '@/lib/squares/grid-size'
import { validateScoreChange, validateScoreValue, validateStageProgression } from '@/lib/squares'
import { MOMENT_LABEL, scoreAt, winMoments as readMoments, type Moment } from '@/lib/squares/win-moments'
import type { SqGame, SqWinner, ScoreChange } from './types'

type Typed = Record<Moment, { home: string; away: string }>
const typedScores = (game: SqGame): Typed => {
  const text = (m: Moment) => {
    const { home, away } = scoreAt(game, m)
    return { home: home?.toString() ?? '', away: away?.toString() ?? '' }
  }
  return { q1: text('q1'), halftime: text('halftime'), q3: text('q3'), final: text('final') }
}

/** The columns a moment's score is kept in, what its row is called, and its name in an error */
const QUARTER_FORM: Record<Moment, { column: string; row: string; name: string }> = {
  q1: { column: 'q1_', row: 'End of Q1', name: 'Q1' },
  halftime: { column: 'halftime_', row: 'Halftime', name: 'Halftime' },
  q3: { column: 'q3_', row: 'End of Q3', name: 'Q3' },
  final: { column: '', row: 'Final Score', name: 'Final' },
}

const MARKED_CLASS: Record<Moment, string> = {
  q1: 'bg-hl-blue text-ink hover:bg-hl-blue',
  halftime: 'bg-hl-green text-ink hover:bg-hl-green',
  q3: 'bg-hl-orange text-ink hover:bg-hl-orange',
  final: 'bg-hl-violet text-ink hover:bg-hl-violet',
}
const MARK_COLUMNS: Record<number, string> = { 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' }

// Score Entry Component
export function ScoreEntry({
  game,
  sqPoolId,
  scoringMode,
  winMoments,
  reverseScoring,
  squares,
  rowNumbers,
  colNumbers,
  gridSize,
  scoreChanges,
  onWinnersCreated,
  onWinnersReplaced,
  onGameScoreUpdated,
  onScoreChangeCreated,
  onScoreChangeUpdated,
}: {
  game: SqGame
  sqPoolId: string
  scoringMode: string
  /** From `winMoments()`: only these are asked for */
  winMoments: Moment[]
  reverseScoring: boolean
  squares: Square[]
  rowNumbers: number[]
  colNumbers: number[]
  gridSize: GridSize
  scoreChanges: ScoreChange[]
  onWinnersCreated: (winners: SqWinner[]) => void
  onWinnersReplaced: (payout: number, winners: SqWinner[]) => void
  onGameScoreUpdated: (homeScore: number, awayScore: number, status?: string) => void
  onScoreChangeCreated: (scoreChange: ScoreChange) => void
  onScoreChangeUpdated: (scoreChange: ScoreChange) => void
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  // Local state for score changes - initialized from props when dialog opens
  const [localScoreChanges, setLocalScoreChanges] = useState<ScoreChange[]>(scoreChanges)

  // Track if we have pending local changes that shouldn't be overwritten
  const hasLocalChanges = useRef(false)

  // Sync from props when they change (unless we have pending local changes while dialog is open)
  useEffect(() => {
    // Always sync when dialog is closed - props are the source of truth
    if (!isOpen) {
      setLocalScoreChanges(scoreChanges)
      hasLocalChanges.current = false
    } else if (!hasLocalChanges.current) {
      // Dialog is open but no pending changes - safe to sync
      setLocalScoreChanges(scoreChanges)
    }
  }, [isOpen, scoreChanges])

  // Score change mode state
  const [newScoreHome, setNewScoreHome] = useState('')
  const [newScoreAway, setNewScoreAway] = useState('')

  // Quarter mode state
  const [typed, setTyped] = useState(() => typedScores(game))
  const type = (moment: Moment, side: 'home' | 'away', value: string) =>
    setTyped((prev) => ({ ...prev, [moment]: { ...prev[moment], [side]: value } }))
  const [status, setStatus] = useState(game.status ?? 'scheduled')

  const isHybridMode = scoringMode === 'hybrid'
  const isScoreChangeMode = scoringMode === 'score_change'

  const sortedScoreChanges = [...localScoreChanges].sort((a, b) => a.change_order - b.change_order)
  const lastScoreChange = sortedScoreChanges[sortedScoreChanges.length - 1]
  const lastHomeScore = lastScoreChange?.home_score ?? 0
  const lastAwayScore = lastScoreChange?.away_score ?? 0

  // Track which quarters are marked (for hybrid mode)
  const isMarked = (moment: Moment) => localScoreChanges.some((sc) => sc.quarter_marker?.includes(moment))

  const handleOpen = () => {
    if (scoringMode === 'score_change' || scoringMode === 'hybrid') {
      setNewScoreHome(lastHomeScore.toString())
      setNewScoreAway(lastAwayScore.toString())
    } else {
      // Quarter mode - reset to current values
      setTyped(typedScores(game))
      setStatus(game.status ?? 'scheduled')
    }
    setError(null)
    setIsOpen(true)
  }

  const grid = { squares, rowNumbers, colNumbers, gridSize, reverseScoring }

  /**
   * The rule can change until the game starts, from another device too, and a sheet opened before that
   * would save winners of the old rule. So every save asks first; the database freezes the rule after.
   */
  const ruleStillStands = async () => {
    const { data, error: readError } = await createClient().from('sq_pools').select('scoring_mode, win_moments').eq('id', sqPoolId).single()
    if (readError || !data) {
      setError(`Nothing was saved (${readError?.message ?? 'the pool could not be read'}). Try again.`)
      return false
    }
    if ((data.scoring_mode ?? 'quarter') === scoringMode && readMoments(data).join() === winMoments.join()) return true
    setError('When winners are picked has changed since this page was opened. Close this window and open it again.')
    router.refresh()
    return false
  }

  /**
   * Save one score change with its winners and the game score: all of it or
   * none of it. The screen only shows it once the database has it.
   */
  const saveScoreChange = async (homeScore: number, awayScore: number, changeOrder: number) => {
    if (!(await ruleStillStands())) return false
    const { error: saveError, winners: saved } = await addScoreChange(createClient(), {
      gameId: game.id,
      homeScore,
      awayScore,
      changeOrder,
      grid,
    })
    if (saveError) {
      setError(saveError)
      return false
    }

    const newScoreChange: ScoreChange = {
      id: crypto.randomUUID(),
      sq_game_id: game.id,
      home_score: homeScore,
      away_score: awayScore,
      change_order: changeOrder,
      quarter_marker: null,
    }
    hasLocalChanges.current = true
    setLocalScoreChanges((prev) => [...prev, newScoreChange])
    // Notify parent for instant UI update outside the modal
    onScoreChangeCreated(newScoreChange)
    onGameScoreUpdated(homeScore, awayScore, 'in_progress')
    onWinnersCreated(
      saved.map((w) => ({
        id: crypto.randomUUID(),
        sq_game_id: game.id,
        square_id: w.square_id,
        win_type: w.win_type,
        payout: w.payout ?? null,
        winner_name: w.winner_name,
      }))
    )
    return true
  }

  const handleAddScoreChange = async () => {
    if (newScoreHome === '' || newScoreAway === '') {
      setError('Please enter both scores')
      return
    }

    const homeScore = parseInt(newScoreHome, 10)
    const awayScore = parseInt(newScoreAway, 10)

    for (const [value, label] of [
      [homeScore, `${game.home_team ?? 'Home'} score`],
      [awayScore, `${game.away_team ?? 'Away'} score`],
    ] as Array<[number, string]>) {
      const valueResult = validateScoreValue(value, label)
      if (!valueResult.isValid) {
        setError(valueResult.error)
        return
      }
    }

    const changeResult = validateScoreChange(
      homeScore,
      awayScore,
      lastHomeScore,
      lastAwayScore,
      game.home_team ?? 'Home',
      game.away_team ?? 'Away'
    )
    if (!changeResult.isValid) {
      setError(changeResult.error)
      return
    }

    setIsLoading(true)
    setError(null)

    const saved = await saveScoreChange(homeScore, awayScore, localScoreChanges.length + 1)
    if (saved) {
      setNewScoreHome(homeScore.toString())
      setNewScoreAway(awayScore.toString())
    }
    setIsLoading(false)
    // Don't router.refresh() here - local state already updated
  }

  const handleAddZeroZero = async () => {
    setIsLoading(true)
    setError(null)
    const saved = await saveScoreChange(0, 0, 1)
    if (saved) {
      // Pre-populate score inputs for next entry
      setNewScoreHome('0')
      setNewScoreAway('0')
    }
    setIsLoading(false)
    // Don't router.refresh() here - local state already updated
  }

  const handleMarkFinal = async () => {
    if (!lastScoreChange) return
    if (
      !confirm(
        `Mark the game final at ${game.away_team ?? 'Away'} ${lastScoreChange.away_score}, ${game.home_team ?? 'Home'} ${lastScoreChange.home_score}? No more scores can be added after this.`
      )
    ) {
      return
    }

    setIsLoading(true)
    setError(null)
    if (!(await ruleStillStands())) {
      setIsLoading(false)
      return
    }
    const { error: finalError } = await markGameFinal(createClient(), {
      gameId: game.id,
      homeScore: lastScoreChange.home_score,
      awayScore: lastScoreChange.away_score,
      grid,
    })
    setIsLoading(false)
    if (finalError) {
      setError(finalError)
      return
    }

    onGameScoreUpdated(lastScoreChange.home_score, lastScoreChange.away_score, 'final')
    closeAndReload()
  }

  // Undo "final" (a mis-tap mid-game, or a late score correction)
  const handleReopen = async () => {
    if (!confirm('Reopen this game? Its final winner is removed until you mark it final again.')) return

    setIsLoading(true)
    setError(null)
    const { error: reopenError } = await reopenGame(createClient(), {
      gameId: game.id,
      hybridFinal:
        isHybridMode && lastScoreChange
          ? {
              changeOrder: lastScoreChange.change_order,
              homeScore: lastScoreChange.home_score,
              awayScore: lastScoreChange.away_score,
              markers: Array.isArray(lastScoreChange.quarter_marker) ? lastScoreChange.quarter_marker : [],
              grid,
            }
          : undefined,
    })
    setIsLoading(false)
    if (reopenError) {
      setError(reopenError)
      return
    }

    if (lastScoreChange) {
      onGameScoreUpdated(lastScoreChange.home_score, lastScoreChange.away_score, 'in_progress')
    }
    closeAndReload()
  }

  // Mark quarter winner (hybrid mode)
  const handleMarkQuarter = async (quarter: Moment) => {
    if (!lastScoreChange) return
    if (
      quarter === 'final' &&
      !confirm(
        `Mark the game final at ${game.away_team ?? 'Away'} ${lastScoreChange.away_score}, ${game.home_team ?? 'Home'} ${lastScoreChange.home_score}? No more scores can be added after this.`
      )
    ) {
      return
    }

    setIsLoading(true)
    setError(null)
    if (!(await ruleStillStands())) {
      setIsLoading(false)
      return
    }
    const supabase = createClient()

    // Build new quarter_marker array by appending to existing (or creating new array)
    // Ensure we always work with an array (handle legacy string data gracefully)
    const rawMarkers = lastScoreChange.quarter_marker
    const existingMarkers: string[] = Array.isArray(rawMarkers)
      ? rawMarkers
      : rawMarkers
        ? [rawMarkers] // Convert legacy string to array
        : []
    const newMarkers: string[] = existingMarkers.includes(quarter)
      ? existingMarkers // Already has this quarter
      : [...existingMarkers, quarter]

    // 1. Update last score_change with quarter_marker array using RPC
    // Uses game_id + change_order (reliable) instead of id (may be temp UUID)
    const { error: markerError } = await supabase.rpc('update_quarter_marker', {
      p_sq_game_id: game.id,
      p_change_order: lastScoreChange.change_order,
      p_quarters: newMarkers,
    })

    if (markerError) {
      setError(markerError.message)
      setIsLoading(false)
      return
    }

    // Immediately update local state so UI reflects the quarter markers (match by change_order since local IDs may be temporary)
    hasLocalChanges.current = true
    const updatedScoreChange = { ...lastScoreChange, quarter_marker: newMarkers }
    setLocalScoreChanges((prev) =>
      prev.map((sc) =>
        sc.change_order === lastScoreChange.change_order ? updatedScoreChange : sc
      )
    )
    // Notify parent for instant UI update outside the modal
    onScoreChangeUpdated(updatedScoreChange)

    // 2+3. Atomically swap this change_order's score_change winners for quarter winners
    //      (payout stores the change_order for grouping)
    const homeScore = lastScoreChange.home_score
    const awayScore = lastScoreChange.away_score
    const newWinners: SqWinner[] = winnersForScore(
      { home: homeScore, away: awayScore },
      grid,
      { forward: `hybrid_${quarter}`, reverse: `hybrid_${quarter}_reverse` },
      lastScoreChange.change_order
    ).map((w) => ({
      id: crypto.randomUUID(),
      sq_game_id: game.id,
      square_id: w.square_id,
      win_type: w.win_type,
      payout: lastScoreChange.change_order,
      winner_name: w.winner_name,
    }))

    const { error: swapError } = await replaceGameWinners(
      supabase,
      game.id,
      newWinners.map((w) => ({
        square_id: w.square_id!,
        win_type: w.win_type,
        winner_name: w.winner_name,
        payout: w.payout ?? undefined,
      })),
      {
        payout: lastScoreChange.change_order,
        winTypes: ['score_change', 'score_change_reverse'],
      }
    )
    if (swapError) {
      setError(swapError.message)
      setIsLoading(false)
      return
    }

    // Notify parent to replace old score_change winners with new hybrid winners
    onWinnersReplaced(lastScoreChange.change_order, newWinners)

    // 4. If marking final, also set game status and close dialog
    if (quarter === 'final') {
      const { error: statusError } = await supabase
        .from('sq_games')
        .update({ status: 'final' })
        .eq('id', game.id)
      if (statusError) {
        setError(`The final winner is saved, but the game was not marked final (${statusError.message}). Close this window and try again.`)
        setIsLoading(false)
        return
      }
      // Notify parent of game status update
      onGameScoreUpdated(homeScore, awayScore, 'final')
      closeAndReload()
    }

    setIsLoading(false)
    // Don't refresh while dialog is open - local state is the source of truth
  }

  // Quarter mode submit handler
  const handleQuarterSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    // Validate entered scores before writing anything
    const scoreFields = winMoments.flatMap((m): Array<[string, string]> => {
      const name = m === 'q1' || m === 'q3' ? QUARTER_FORM[m].name : QUARTER_FORM[m].name.toLowerCase()
      return [
        [typed[m].home, `${game.home_team ?? 'Home'} ${name} score`],
        [typed[m].away, `${game.away_team ?? 'Away'} ${name} score`],
      ]
    })
    for (const [value, label] of scoreFields) {
      if (value === '') continue
      const result = validateScoreValue(parseInt(value, 10), label)
      if (!result.isValid) {
        setError(result.error)
        return
      }
    }

    // Cumulative scores: each stage must be >= the previous one
    const entered = winMoments.flatMap((moment) => {
      const { home, away } = typed[moment]
      return home !== '' && away !== '' ? [{ moment, label: QUARTER_FORM[moment].name, home: parseInt(home, 10), away: parseInt(away, 10) }] : []
    })
    const progression = validateStageProgression(entered)
    if (!progression.isValid) {
      setError(progression.error)
      return
    }

    // The final always counts, so a final game with no final score would end with no final winner
    if (status === 'final' && !entered.some((e) => e.moment === 'final')) {
      setError('Type the final score before marking the game final.')
      return
    }

    setIsLoading(true)
    if (!(await ruleStillStands())) {
      setIsLoading(false)
      return
    }

    const supabase = createClient()

    // Only the moments that count are on the form, so only they are written
    const updates: Record<string, unknown> = { status }
    for (const m of winMoments) {
      updates[`${QUARTER_FORM[m].column}home_score`] = typed[m].home !== '' ? parseInt(typed[m].home, 10) : null
      updates[`${QUARTER_FORM[m].column}away_score`] = typed[m].away !== '' ? parseInt(typed[m].away, 10) : null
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

    // Recompute the full winner set and replace atomically (single transaction)
    const newWinners: WinnerInsert[] = entered.flatMap(({ moment, home, away }) => {
      // The final has a winner only once the game is over; until then it is the score so far
      if (moment === 'final' && status !== 'final') return []
      // The saved names for the final are score_change_final and its reverse (the database allows no plain 'final')
      const name = moment === 'final' ? 'score_change_final' : moment
      // With reverse scoring on, a same-digit score is two wins for the one square
      return winnersForScore({ home, away }, grid, { forward: name, reverse: `${name}_reverse` })
    })

    const { error: winnersError } = await replaceGameWinners(supabase, game.id, newWinners)
    if (winnersError) {
      setError(winnersError.message)
      setIsLoading(false)
      return
    }

    setIsLoading(false)
    closeAndReload()
  }

  const isFinal = game.status === 'final'
  const isQuarterMode = scoringMode === 'quarter'

  // Handle dialog close - refresh data when closing
  // Closing from code does not fire the dialog's onOpenChange, so reload here:
  // the page behind the dialog shows winners and status as saved
  const closeAndReload = () => {
    setIsOpen(false)
    router.refresh()
  }

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open)
    if (!open) {
      // Refresh server data when dialog closes
      router.refresh()
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" onClick={handleOpen}>
          {isFinal ? 'View Scores' : 'Enter Scores'}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Enter Scores</DialogTitle>
          <DialogDescription>
            {game.game_name} - {game.away_team} @ {game.home_team}
          </DialogDescription>
        </DialogHeader>

        {isQuarterMode ? (
          <form onSubmit={handleQuarterSubmit}>
            <div className="space-y-4 py-4">
              {/* Team labels row */}
              <div className="grid grid-cols-3 gap-2 items-center">
                <div className="text-center text-xs text-muted-foreground truncate">{game.away_team}</div>
                <div></div>
                <div className="text-center text-xs text-muted-foreground truncate">{game.home_team}</div>
              </div>

              {winMoments.map((m) => {
                const boxClass = m === 'final' ? 'text-center text-lg font-bold' : 'text-center'
                const { row } = QUARTER_FORM[m]
                return (
                  <div key={m}>
                    <Label className="text-sm font-medium mb-2 block">{row}</Label>
                    <div className="grid grid-cols-3 gap-2 items-center">
                      <Input
                        type="number"
                        min="0"
                        aria-label={`${game.away_team ?? 'Away'}, ${row}`}
                        value={typed[m].away}
                        onChange={(e) => type(m, 'away', e.target.value)}
                        className={boxClass}
                      />
                      <div className="text-center text-muted-foreground text-sm">-</div>
                      <Input
                        type="number"
                        min="0"
                        aria-label={`${game.home_team ?? 'Home'}, ${row}`}
                        value={typed[m].home}
                        onChange={(e) => type(m, 'home', e.target.value)}
                        className={boxClass}
                      />
                    </div>
                  </div>
                )
              })}

              {/* Status */}
              <div className="space-y-2 pt-2">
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
                    className={status === 'in_progress' ? 'bg-hl-yellow text-ink hover:bg-hl-yellow/80' : ''}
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
                {isLoading ? 'Saving...' : 'Save Scores'}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          /* Score Change Mode */
          <div className="space-y-4 py-4">
            {/* Current score */}
            <div className="text-center py-2 bg-muted rounded-md">
              <div className="text-xs text-muted-foreground">Current Score</div>
              <div className="text-2xl font-bold">
                {game.away_score ?? 0} - {game.home_score ?? 0}
              </div>
              <div className="text-xs text-muted-foreground">
                {localScoreChanges.length} score change{localScoreChanges.length !== 1 ? 's' : ''}
              </div>
            </div>

            {localScoreChanges.length === 0 && !isFinal && (
              <Button onClick={handleAddZeroZero} disabled={isLoading} className="w-full" variant="outline">
                Start Game (0-0)
              </Button>
            )}

            {localScoreChanges.length > 0 && !isFinal && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Add Score Change</Label>
                  <span className="text-xs text-muted-foreground">Only one team can score at a time</span>
                </div>
                <div className="grid grid-cols-3 gap-2 items-center">
                  <div className="text-center">
                    <div className="text-xs text-muted-foreground mb-1">{game.away_team}</div>
                    <Input
                      type="number"
                      min={lastAwayScore}
                      value={newScoreAway}
                      onChange={(e) => setNewScoreAway(e.target.value)}
                      className="text-center text-lg font-bold"
                    />
                  </div>
                  <div className="text-center text-muted-foreground pt-5">-</div>
                  <div className="text-center">
                    <div className="text-xs text-muted-foreground mb-1">{game.home_team}</div>
                    <Input
                      type="number"
                      min={lastHomeScore}
                      value={newScoreHome}
                      onChange={(e) => setNewScoreHome(e.target.value)}
                      className="text-center text-lg font-bold"
                    />
                  </div>
                </div>
                <Button onClick={handleAddScoreChange} disabled={isLoading} className="w-full">
                  Add Score Change
                </Button>
              </div>
            )}

            {/* Quarter marker buttons (hybrid mode only) */}
            {isHybridMode && localScoreChanges.length > 0 && !isFinal && (
              <div className="space-y-2 border-t pt-4">
                <Label className="text-sm">Mark Quarter Winner</Label>
                <div className="text-xs text-muted-foreground mb-2">
                  Current score ({lastAwayScore}-{lastHomeScore}) will be marked as quarter winner
                </div>
                <div className={cn('grid gap-2', MARK_COLUMNS[winMoments.length])}>
                  {winMoments.map((m, i) => {
                    const marked = isMarked(m)
                    // In game order: each waits for the one before it that counts
                    const waiting = i > 0 && !isMarked(winMoments[i - 1])
                    return (
                      <Button
                        key={m}
                        type="button"
                        onClick={() => handleMarkQuarter(m)}
                        disabled={isLoading || marked || waiting}
                        variant={marked ? 'default' : 'outline'}
                        size="sm"
                        className={marked ? MARKED_CLASS[m] : ''}
                      >
                        {marked ? `✓ ${MOMENT_LABEL[m]}` : MOMENT_LABEL[m]}
                      </Button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Mark final button (score_change mode only) */}
            {isScoreChangeMode && localScoreChanges.length > 0 && !isFinal && (
              <Button onClick={handleMarkFinal} disabled={isLoading} variant="secondary" className="w-full">
                Mark Game Final
              </Button>
            )}

            {isFinal && (
              <div className="space-y-3 py-2 text-center">
                <p className="text-muted-foreground">Game is final. No more score changes can be added.</p>
                <Button onClick={handleReopen} disabled={isLoading} variant="outline" className="min-h-11 w-full">
                  {isLoading ? 'Reopening...' : 'Reopen game'}
                </Button>
                <p className="text-xs text-muted-foreground">
                  Marked final by mistake, or the last score needs fixing? Reopening removes the final winner until you mark it final again.
                </p>
              </div>
            )}

            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={closeAndReload}>
                Close
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
