/**
 * The commissioner's ESPN sync for multi-game squares (NFL playoffs, March
 * Madness): save one ESPN score to a game and settle its winners.
 *
 * Winners are saved BEFORE the game is marked final. If they do not save, the
 * game stays in progress and the caller is told, so the sync control stays on
 * screen and the next sync tries again; a game is never final without winners.
 *
 * A reply that says the game has not started writes nothing, so a live game is
 * never moved back to scheduled. The halftime score counts only once the half
 * is over (halftime, a later period, or final), never a running second-quarter score.
 */
import type { createClient } from '@/lib/supabase/client'
import type { EspnGameSnapshot } from './espn-game'
import { computeGameWinners, countingScores, sameWinners } from './game-winners'
import { replaceGameWinners } from './winners'

export interface LiveSyncGame {
  gameId: string
  sqPoolId: string
  paysHalftime: boolean
  reverseScoring: boolean
  rowNumbers: number[]
  colNumbers: number[]
}

export async function applyEspnScore(
  supabase: ReturnType<typeof createClient>,
  game: LiveSyncGame,
  score: EspnGameSnapshot
): Promise<{ error: string | null; final: boolean }> {
  // Not started (or postponed): nothing to save, and a live game stays live
  if (score.status === 'scheduled') return { error: null, final: false }

  const updates: Record<string, unknown> = {
    status: score.status,
    home_score: score.homeScore,
    away_score: score.awayScore,
    current_period: score.period,
    current_clock: score.clock,
  }
  const halfOver = score.status === 'final' || score.isHalftime || (score.period ?? 0) > 2
  const halfKnown = halfOver && score.halftimeHomeScore !== null && score.halftimeAwayScore !== null
  if (game.paysHalftime && halfKnown) {
    updates.halftime_home_score = score.halftimeHomeScore
    updates.halftime_away_score = score.halftimeAwayScore
  }
  if (score.q1HomeScore !== null) {
    updates.q1_home_score = score.q1HomeScore
    updates.q1_away_score = score.q1AwayScore
  }
  if (score.q3HomeScore !== null) {
    updates.q3_home_score = score.q3HomeScore
    updates.q3_away_score = score.q3AwayScore
  }

  // Which scores have decided a winner: halftime once the half is in (on a game
  // that pays it), the final once the game is final
  const counting = countingScores({
    status: score.status,
    home_score: score.homeScore,
    away_score: score.awayScore,
    halftime_home_score: halfKnown ? score.halftimeHomeScore : null,
    halftime_away_score: halfKnown ? score.halftimeAwayScore : null,
    pays_halftime: game.paysHalftime,
  })

  let winnersError: string | null = null
  if (counting.halftime || counting.final) {
    winnersError = await settleWinners(supabase, game, counting)
  }

  const isFinal = score.status === 'final'
  // Not final until its winners are saved
  if (winnersError && isFinal) updates.status = 'in_progress'

  const { error: updateError } = await supabase.from('sq_games').update(updates).eq('id', game.gameId)
  if (updateError) return { error: updateError.message, final: false }

  if (winnersError) {
    return {
      error: `The score is saved, but the winners did not save (${winnersError}). Tap Sync to try again.`,
      final: false,
    }
  }
  return { error: null, final: isFinal }
}

/** Bring the game's recorded winners in line with its scores; null when they are right. */
async function settleWinners(
  supabase: ReturnType<typeof createClient>,
  game: LiveSyncGame,
  counting: ReturnType<typeof countingScores>
): Promise<string | null> {
  const { data: squares, error: squaresError } = await supabase
    .from('sq_squares')
    .select('id, row_index, col_index, participant_name')
    .eq('sq_pool_id', game.sqPoolId)
  if (squaresError || !squares) return squaresError?.message ?? 'could not read the squares'

  const expected = computeGameWinners({
    squares,
    rowNumbers: game.rowNumbers,
    colNumbers: game.colNumbers,
    reverseScoring: game.reverseScoring,
    ...counting,
  })

  const { data: recorded, error: recordedError } = await supabase
    .from('sq_winners')
    .select('square_id, win_type')
    .eq('sq_game_id', game.gameId)
  if (recordedError) return recordedError.message
  if (sameWinners(recorded ?? [], expected)) return null

  const { error } = await replaceGameWinners(supabase, game.gameId, expected)
  return error?.message ?? null
}
