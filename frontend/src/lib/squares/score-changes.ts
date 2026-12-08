/**
 * Every-score and hybrid squares: the writes behind "Add score", "Mark game
 * final" and "Reopen game". Each is several database writes; here every one is
 * checked and a failure part-way is undone, so the commissioner's screen never
 * shows a score or a winner that was not saved.
 *
 * Winners always go through the replace_sq_game_winners RPC (one transaction),
 * never raw inserts, so repeating a step cannot create duplicate winners.
 */
import type { createClient } from '@/lib/supabase/client'
import { winnersForScore, type WinnerGrid } from './game-winners'
import { deleteScoreChangesFrom, replaceGameWinners, type WinnerInsert } from './winners'

type Client = ReturnType<typeof createClient>

export const FINAL_WIN_TYPES = ['score_change_final', 'score_change_final_reverse'] as const
const HYBRID_FINAL_WIN_TYPES = ['hybrid_final', 'hybrid_final_reverse']

export interface WriteResult {
  error: string | null
  /** The winners now on record for this step (empty when it failed) */
  winners: WinnerInsert[]
}

/** Update the game row; "no row changed" (not a commissioner, game gone) counts as a failure. */
async function updateGame(
  supabase: Client,
  gameId: string,
  values: { home_score?: number; away_score?: number; status?: string }
): Promise<string | null> {
  const { data, error } = await supabase.from('sq_games').update(values).eq('id', gameId).select('id')
  if (error) return error.message
  if (!data || data.length === 0) return 'the game could not be updated'
  return null
}

/**
 * Add one score change with its winner(s) and move the game's score to it.
 * If the winners or the game score do not save, the score change is taken back
 * out, so it is all there or none of it is.
 */
export async function addScoreChange(
  supabase: Client,
  input: { gameId: string; homeScore: number; awayScore: number; changeOrder: number; grid: WinnerGrid }
): Promise<WriteResult> {
  const { gameId, homeScore, awayScore, changeOrder, grid } = input

  const { error: insertError } = await supabase.from('sq_score_changes').insert({
    sq_game_id: gameId,
    home_score: homeScore,
    away_score: awayScore,
    change_order: changeOrder,
  })
  // Nothing was written (often: someone else just added this score). Nothing to undo.
  if (insertError) return { error: insertError.message, winners: [] }

  const winners = winnersForScore(
    { home: homeScore, away: awayScore },
    grid,
    { forward: 'score_change', reverse: 'score_change_reverse' },
    changeOrder
  )

  const { error: winnersError } = await replaceGameWinners(supabase, gameId, winners, { payout: changeOrder })
  const failure =
    winnersError?.message ??
    (await updateGame(supabase, gameId, { home_score: homeScore, away_score: awayScore, status: 'in_progress' }))
  if (!failure) return { error: null, winners }

  // Take the score change (and any winners written for it) back out
  const { error: undoError } = await deleteScoreChangesFrom(supabase, gameId, changeOrder)
  return {
    error: undoError
      ? `That score was only partly saved (${failure}). Close this window and check the score log before adding it again.`
      : `That score was not saved (${failure}). Nothing changed; try again.`,
    winners: [],
  }
}

/**
 * Mark an every-score game final: record the final-score winners, then set the
 * status. The winners are replaced, not added, so a second tap or a second
 * commissioner cannot create duplicate final winners.
 */
export async function markGameFinal(
  supabase: Client,
  input: { gameId: string; homeScore: number; awayScore: number; grid: WinnerGrid }
): Promise<WriteResult> {
  const { gameId, homeScore, awayScore, grid } = input
  const winners = winnersForScore(
    { home: homeScore, away: awayScore },
    grid,
    { forward: FINAL_WIN_TYPES[0], reverse: FINAL_WIN_TYPES[1] }
  )

  const { error: winnersError } = await replaceGameWinners(supabase, gameId, winners, {
    winTypes: [...FINAL_WIN_TYPES],
  })
  if (winnersError) return { error: winnersError.message, winners: [] }

  const statusError = await updateGame(supabase, gameId, { status: 'final' })
  if (!statusError) return { error: null, winners }

  await replaceGameWinners(supabase, gameId, [], { winTypes: [...FINAL_WIN_TYPES] })
  return { error: `The game was not marked final (${statusError}). Try again.`, winners: [] }
}

/**
 * Undo "final": the game goes back to in progress and its final-score winners
 * are removed, so scores can be added or deleted again.
 *
 * In hybrid mode "Final" is a marker on the last score change, which swapped
 * that score's every-score winners for final winners; pass `hybridFinal` to
 * take the marker off and put the every-score winners back.
 */
export async function reopenGame(
  supabase: Client,
  input: {
    gameId: string
    hybridFinal?: {
      changeOrder: number
      homeScore: number
      awayScore: number
      /** The last score change's markers as they are now, including 'final' */
      markers: string[]
      grid: WinnerGrid
    }
  }
): Promise<{ error: string | null }> {
  const { gameId, hybridFinal } = input

  const statusError = await updateGame(supabase, gameId, { status: 'in_progress' })
  if (statusError) return { error: `The game was not reopened (${statusError}).` }

  if (!hybridFinal) {
    const { error } = await replaceGameWinners(supabase, gameId, [], { winTypes: [...FINAL_WIN_TYPES] })
    return { error: error ? `The game is open again, but its final winners were not removed (${error.message}). Mark it final again to correct them.` : null }
  }

  const remaining = hybridFinal.markers.filter((m) => m !== 'final')
  const { error: markerError } = await supabase.rpc('update_quarter_marker', {
    p_sq_game_id: gameId,
    p_change_order: hybridFinal.changeOrder,
    p_quarters: remaining,
  })
  if (markerError) {
    return { error: `The game is open again, but the Final marker was not removed (${markerError.message}).` }
  }

  // With no quarter marker left on that score, it is an ordinary score change again
  const restored =
    remaining.length === 0
      ? winnersForScore(
          { home: hybridFinal.homeScore, away: hybridFinal.awayScore },
          hybridFinal.grid,
          { forward: 'score_change', reverse: 'score_change_reverse' },
          hybridFinal.changeOrder
        )
      : []
  const { error } = await replaceGameWinners(supabase, gameId, restored, {
    payout: hybridFinal.changeOrder,
    winTypes: HYBRID_FINAL_WIN_TYPES,
  })
  return { error: error ? `The game is open again, but its final winners were not removed (${error.message}).` : null }
}
