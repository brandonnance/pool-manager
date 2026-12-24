/**
 * Saving an ESPN score to a multi-game squares game (NFL playoffs, March
 * Madness). `espnScorePatch` is the one rule for what an ESPN reply writes to a
 * game row; the page-view refresh (refresh-scores.ts), the commissioner's
 * `Sync now` (`applyEspnScore`, through POST /api/squares/sync-score) and linking
 * a game that has started (`applyEspnScore`, through POST /api/squares/game-teams)
 * all use it.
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
import { toGridSize, type GridSize } from './grid-size'
import { replaceGameWinners } from './winners'

export interface LiveSyncGame {
  gameId: string
  sqPoolId: string
  paysHalftime: boolean
  reverseScoring: boolean
  /** Null only when the pool could not be read: then no winner is saved */
  gridSize: GridSize | null
  /** Null (or not ten digits) until numbers are locked: the score saves, no winner does */
  rowNumbers: number[] | null
  colNumbers: number[] | null
  /** NFL playoffs and March Madness: the row takes ESPN's team names (see `espnTeams`) */
  takesEspnTeams: boolean
  /** The halftime score already on the row: it still counts when a reply carries none */
  halftimeHomeScore: number | null
  halftimeAwayScore: number | null
}

/** A write to a game row: what an ESPN reply writes, plus the ESPN id when a game is linked. */
export type GameRowWrite = GamePatch & { espn_game_id?: string | null }

/**
 * The game as `applyEspnScore` needs it: its pool's grid (the numbers only once
 * they are locked, so no winner is saved before) and the halftime score already
 * on the row. A linked NFL playoffs or March Madness game takes ESPN's names.
 */
export async function liveSyncGame(
  supabase: SupabaseClient<Database>,
  sqPoolId: string,
  game: {
    id: string
    pays_halftime: boolean | null
    halftime_home_score: number | null
    halftime_away_score: number | null
  }
): Promise<LiveSyncGame> {
  const { data: grid } = await supabase
    .from('sq_pools')
    .select('numbers_locked, row_numbers, col_numbers, grid_size, reverse_scoring')
    .eq('id', sqPoolId)
    .maybeSingle()
  const numbersLocked = grid?.numbers_locked === true
  return {
    gameId: game.id,
    sqPoolId,
    paysHalftime: game.pays_halftime === true,
    reverseScoring: grid?.reverse_scoring === true,
    gridSize: grid ? toGridSize(grid.grid_size) : null,
    rowNumbers: numbersLocked ? (grid?.row_numbers ?? null) : null,
    colNumbers: numbersLocked ? (grid?.col_numbers ?? null) : null,
    takesEspnTeams: true,
    halftimeHomeScore: game.halftime_home_score,
    halftimeAwayScore: game.halftime_away_score,
  }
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
 * half is over; a score or period score ESPN does not give is left as it is, never blanked.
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
    current_period: score.period,
    current_clock: score.clock,
  }
  if (score.homeScore !== null && score.awayScore !== null) {
    patch.home_score = score.homeScore
    patch.away_score = score.awayScore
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

/**
 * Save one ESPN reply to a game row and settle its winners. `alsoWrite` goes in
 * the same update (linking a game: its ESPN id, kickoff time and names).
 */
export async function applyEspnScore(
  supabase: SupabaseClient<Database>,
  game: LiveSyncGame,
  score: EspnGameSnapshot,
  alsoWrite: GameRowWrite = {}
): Promise<{ error: string | null; final: boolean }> {
  const updates: GameRowWrite = { ...alsoWrite, ...espnScorePatch(score, game.paysHalftime, game.takesEspnTeams) }
  // Nothing to save (not started, no names to take), and a live game stays live
  if (Object.keys(updates).length === 0) return { error: null, final: false }

  // Which scores have decided a winner: halftime once the half is in (on a game
  // that pays it; the row's stored half when this reply carries none), the final
  // once the game is final
  const [halftimeHome, halftimeAway] =
    updates.halftime_home_score != null && updates.halftime_away_score != null
      ? [updates.halftime_home_score, updates.halftime_away_score]
      : [game.halftimeHomeScore, game.halftimeAwayScore]
  const counting = countingScores({
    status: score.status,
    home_score: score.homeScore,
    away_score: score.awayScore,
    halftime_home_score: halftimeHome,
    halftime_away_score: halftimeAway,
    pays_halftime: game.paysHalftime,
  })
  const numbersReady = game.gridSize !== null && game.rowNumbers?.length === 10 && game.colNumbers?.length === 10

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
    gridSize: game.gridSize!,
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
