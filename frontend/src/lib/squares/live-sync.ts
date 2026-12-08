/**
 * Saving an ESPN score to a multi-game squares game (NFL playoffs, March
 * Madness). `espnScorePatch` is the one rule for what an ESPN reply writes to a
 * game row; the page-view refresh (refresh-scores.ts) and the commissioner's
 * `Sync now` (`applyEspnScore`, through POST /api/squares/sync-score) both use it.
 *
 * A linked NFL playoffs or March Madness game takes ESPN's two team names in
 * ESPN's order on every write, before or after kickoff, whenever ESPN names both
 * (`espnTeams`), so a score is never saved under the other team's name. College
 * Football keeps its own rule (`planScoreRefresh` in bowl-season.ts).
 *
 * A reply that says the game has not started writes no score or status (only
 * the names and ESPN's kickoff time, since kickoffs move), so a live game is
 * never moved back to scheduled. The halftime
 * score counts only once the half is over (halftime, a later period, or final),
 * never a running second-quarter score.
 *
 * `applyEspnScore` saves winners BEFORE the game is marked final. If they do
 * not save, the game stays in progress and the caller is told, so the next
 * sync tries again; a game is never final without winners. Server only.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { GamePatch } from './bowl-season'
import type { EspnGameSnapshot } from './espn-game'
import { TBD_TEAM } from './espn-competition'
import { computeGameWinners, countingScores, sameWinners } from './game-winners'
import { replaceGameWinners } from './winners'

export interface LiveSyncGame {
  gameId: string
  sqPoolId: string
  paysHalftime: boolean
  reverseScoring: boolean
  /** Null (or not ten digits) until numbers are locked: the score saves, no winner does */
  rowNumbers: number[] | null
  colNumbers: number[] | null
  /** NFL playoffs and March Madness: the row takes ESPN's team names (see `espnTeams`) */
  takesEspnTeams: boolean
}

/**
 * ESPN's home and away names for a game row, in ESPN's order; null while ESPN
 * lists either side as TBD (the row's names are kept then).
 */
export function espnTeams(score: Pick<EspnGameSnapshot, 'homeTeam' | 'awayTeam'>): {
  home_team: string
  away_team: string
} | null {
  if (score.homeTeam === TBD_TEAM || score.awayTeam === TBD_TEAM) return null
  return { home_team: score.homeTeam, away_team: score.awayTeam }
}

/**
 * What one ESPN reply writes to a game row; null when it writes nothing. With
 * `takeTeams`, ESPN's names come first (`espnTeams`). A game that has not
 * started (or is postponed or canceled) gets no score or status, only ESPN's
 * kickoff time (never a null one, so a stored time is never cleared). The
 * halftime score is kept only on a game that pays halftime and only once the
 * half is over; a period score ESPN does not give yet is left as it is, never blanked.
 */
export function espnScorePatch(
  score: EspnGameSnapshot,
  paysHalftime: boolean,
  takeTeams: boolean
): GamePatch | null {
  const teams = takeTeams ? espnTeams(score) : null
  if (score.status === 'scheduled') {
    const patch: GamePatch = { ...teams, ...(score.gameTime ? { game_time: score.gameTime } : {}) }
    return Object.keys(patch).length > 0 ? patch : null
  }

  const patch: GamePatch = {
    ...teams,
    status: score.status,
    home_score: score.homeScore,
    away_score: score.awayScore,
    current_period: score.period,
    current_clock: score.clock,
  }
  const halfOver = score.status === 'final' || score.isHalftime || (score.period ?? 0) > 2
  if (paysHalftime && halfOver && score.halftimeHomeScore !== null && score.halftimeAwayScore !== null) {
    patch.halftime_home_score = score.halftimeHomeScore
    patch.halftime_away_score = score.halftimeAwayScore
  }
  if (score.q1HomeScore !== null && score.q1AwayScore !== null) {
    patch.q1_home_score = score.q1HomeScore
    patch.q1_away_score = score.q1AwayScore
  }
  if (score.q3HomeScore !== null && score.q3AwayScore !== null) {
    patch.q3_home_score = score.q3HomeScore
    patch.q3_away_score = score.q3AwayScore
  }
  return patch
}

export async function applyEspnScore(
  supabase: SupabaseClient<Database>,
  game: LiveSyncGame,
  score: EspnGameSnapshot
): Promise<{ error: string | null; final: boolean }> {
  const updates = espnScorePatch(score, game.paysHalftime, game.takesEspnTeams)
  // Nothing to save (not started, no names to take), and a live game stays live
  if (!updates) return { error: null, final: false }

  // Which scores have decided a winner: halftime once the half is in (on a game
  // that pays it), the final once the game is final
  const counting = countingScores({
    status: score.status,
    home_score: score.homeScore,
    away_score: score.awayScore,
    halftime_home_score: updates.halftime_home_score ?? null,
    halftime_away_score: updates.halftime_away_score ?? null,
    pays_halftime: game.paysHalftime,
  })
  const numbersReady = game.rowNumbers?.length === 10 && game.colNumbers?.length === 10

  let winnersError: string | null = null
  if (numbersReady && (counting.halftime || counting.final)) {
    winnersError = await settleWinners(supabase, game, counting)
  }

  const isFinal = score.status === 'final'
  // Not final until its winners are saved
  if (winnersError && isFinal) updates.status = 'in_progress'

  const { error: updateError } = await supabase.from('sq_games').update(updates).eq('id', game.gameId)
  if (updateError) return { error: updateError.message, final: false }

  if (winnersError) {
    return {
      error: `The score is saved, but the winners did not save (${winnersError}). Tap Sync now to try again.`,
      final: false,
    }
  }
  return { error: null, final: isFinal }
}

/** Bring the game's recorded winners in line with its scores (numbers locked); null when they are right. */
async function settleWinners(
  supabase: SupabaseClient<Database>,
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
    rowNumbers: game.rowNumbers!,
    colNumbers: game.colNumbers!,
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
