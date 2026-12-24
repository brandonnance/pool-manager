/**
 * Server-side score refresh for squares pools whose games come from ESPN:
 * College Football (the whole postseason in one ESPN call), NFL playoffs and
 * March Madness (each linked game that is live or due, looked up by its ESPN
 * id). Single-game pools are scored by hand and never refreshed here.
 *
 * Runs when anyone views the pool, so no commissioner tab has to be left open.
 * A burst of views does the work once: the first to claim the pool's minute
 * asks ESPN, everyone else returns at once.
 *
 * Server only (service-role client). The caller needs no authorization because
 * nothing here is chosen by the caller: scores come from ESPN, winners from the
 * scores and the locked grid.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/types/database'
import {
  SCORE_REFRESH_INTERVAL_MS,
  needsEspnRefresh,
  perGameRefreshDue,
  planScoreRefresh,
  sameInstant,
  teamFillDue,
  type BowlGameRow,
  type GamePatch,
} from './bowl-season'
import { fetchPostseason, postseasonSeasonYear, type PostseasonGame } from './espn-postseason'
import { fetchEspnGameById, type EspnGameSnapshot, type EspnSport } from './espn-game'
import { isBowlSeason, linksGamesToEspnById, perGameEspnSport } from './event-types'
import { computeGameWinners, countingScores, sameWinners, type WinnerSquare } from './game-winners'
import { toGridSize, type GridSize } from './grid-size'
import { espnScorePatch } from './live-sync'
import type { WinnerInsert } from './winners'

export interface PoolForRefresh {
  id: string
  event_type: string | null
  /** 'single_game' pools are scored by hand; undefined is read as a multi-game pool */
  mode?: string | null
  pool_status: string | null
  numbers_locked: boolean
  row_numbers: number[] | null
  col_numbers: number[] | null
  grid_size: GridSize
  reverse_scoring: boolean
  /** When this pool's refresh slot was last taken; null if never */
  scores_synced_at: string | null
  /** When the last ESPN check failed; null once one works */
  scores_failed_at: string | null
}

export interface RecordedWinner {
  sq_game_id: string
  square_id: string | null
  win_type: string
}

/** The database access the refresh needs, separated so the flow can be tested. */
export interface ScoreStore {
  getPool(sqPoolId: string): Promise<PoolForRefresh | null>
  getGames(sqPoolId: string): Promise<BowlGameRow[]>
  /** Atomically take this pool's refresh slot; false if someone took it within the interval */
  claim(sqPoolId: string, now: Date, intervalMs: number): Promise<boolean>
  /** Note that the last ESPN check failed at this time, or null that it worked */
  markFailed(sqPoolId: string, at: string | null): Promise<void>
  updateGame(gameId: string, patch: GamePatch): Promise<void>
  getSquares(sqPoolId: string): Promise<WinnerSquare[]>
  getWinners(gameIds: string[]): Promise<RecordedWinner[]>
  replaceWinners(gameId: string, winners: WinnerInsert[]): Promise<void>
}

export type RefreshReason =
  /** No such pool, or one whose scores do not come from ESPN (single game) */
  | 'not_espn_pool'
  | 'completed'
  | 'nothing_due'
  | 'throttled'
  | 'ok'
  | 'espn_failed'

export interface RefreshResult {
  reason: RefreshReason
  gamesUpdated: number
  winnersUpdated: number
}

interface Deps {
  now?: () => Date
  /** College Football: the whole postseason */
  fetchGames?: (seasonYear: number) => Promise<PostseasonGame[]>
  /** NFL playoffs, March Madness: one game by its ESPN id; null when ESPN does not know it */
  fetchGameById?: (sport: EspnSport, espnGameId: string) => Promise<EspnGameSnapshot | null>
}

const skipped = (reason: RefreshReason): RefreshResult => ({ reason, gamesUpdated: 0, winnersUpdated: 0 })

/** Whether a game has, or should have, winners on record. */
function hasCountingScore(game: BowlGameRow): boolean {
  const { halftime, final } = countingScores(game)
  return halftime !== null || final !== null
}

export async function refreshBowlSeasonScores(
  store: ScoreStore,
  sqPoolId: string,
  deps: Deps = {}
): Promise<RefreshResult> {
  const now = (deps.now ?? (() => new Date()))()
  const fetchGames = deps.fetchGames ?? fetchPostseason
  const fetchGameById = deps.fetchGameById ?? fetchEspnGameById

  const pool = await store.getPool(sqPoolId)
  if (!pool || pool.mode === 'single_game') return skipped('not_espn_pool')
  // NFL playoffs and March Madness read each game by id; College Football the whole postseason
  const perGameSport = linksGamesToEspnById(pool) ? perGameEspnSport(pool.event_type) : null
  if (!perGameSport && !isBowlSeason(pool.event_type)) return skipped('not_espn_pool')
  if (pool.pool_status === 'completed') return skipped('completed')

  let games = await store.getGames(sqPoolId)
  const numbersReady =
    pool.numbers_locked && pool.row_numbers?.length === 10 && pool.col_numbers?.length === 10
  // ESPN is asked when a linked game is live or due. A linked NFL playoffs or March
  // Madness game with no kickoff time, or still scheduled well past it, is asked
  // about once per half hour (`perGameRefreshDue`). College Football also asks
  // about every half hour while a playoff slot is still TBD, so teams fill in as
  // earlier rounds finish, and for a finished game still missing its halftime score.
  const dueGames = perGameSport
    ? games.filter((g) => perGameRefreshDue(g, pool.scores_synced_at, now))
    : []
  const espnDue = perGameSport
    ? dueGames.length > 0
    : needsEspnRefresh(games, now) || teamFillDue(games, pool.scores_synced_at, now)
  // Winners can be owed without any ESPN call: numbers locked after a game finished
  const winnersDue = numbersReady && games.some(hasCountingScore)
  if (!espnDue && !winnersDue) return skipped('nothing_due')

  if (!(await store.claim(sqPoolId, now, SCORE_REFRESH_INTERVAL_MS))) return skipped('throttled')

  let gamesUpdated = 0
  let espnFailed = false
  if (espnDue && perGameSport) {
    const result = await refreshGamesById(store, dueGames, (id) => fetchGameById(perGameSport, id))
    gamesUpdated = result.updated.size
    espnFailed = result.failed
    games = games.map((g) => (result.updated.has(g.id) ? { ...g, ...result.updated.get(g.id) } : g))
  } else if (espnDue) {
    try {
      const espnGames = await fetchGames(postseasonSeasonYear(now))
      // An empty or unreadable reply must not pass for "nothing new"
      const listed = new Set(espnGames.map((g) => g.espn_game_id))
      if (!games.some((g) => g.espn_game_id && listed.has(g.espn_game_id))) {
        throw new Error("ESPN listed none of the pool's games")
      }
      const updates = planScoreRefresh(games, espnGames)
      for (const { id, patch } of updates) {
        await store.updateGame(id, patch)
      }
      gamesUpdated = updates.length
      const patches = new Map(updates.map((u) => [u.id, u.patch]))
      games = games.map((g) => (patches.has(g.id) ? { ...g, ...patches.get(g.id) } : g))
    } catch (error) {
      // ESPN down or slow: keep what we have and still settle winners from it
      console.error('Squares score refresh: ESPN fetch failed', error)
      espnFailed = true
    }
  }

  if (espnDue && (espnFailed || pool.scores_failed_at !== null)) {
    await store.markFailed(sqPoolId, espnFailed ? now.toISOString() : null)
  }

  let winnersUpdated = 0
  if (numbersReady) {
    const squares = await store.getSquares(sqPoolId)
    const recorded = await store.getWinners(games.map((g) => g.id))
    for (const game of games) {
      const expected = computeGameWinners({
        squares,
        rowNumbers: pool.row_numbers!,
        colNumbers: pool.col_numbers!,
        gridSize: pool.grid_size,
        reverseScoring: pool.reverse_scoring,
        ...countingScores(game),
      })
      const have = recorded.filter((w) => w.sq_game_id === game.id)
      if (sameWinners(have, expected)) continue
      await store.replaceWinners(game.id, expected)
      winnersUpdated++
    }
  }

  return { reason: espnFailed ? 'espn_failed' : 'ok', gamesUpdated, winnersUpdated }
}

/**
 * Read each due game from ESPN by its id and save what changed, ESPN's team
 * names in ESPN's order included (`espnScorePatch`). One game ESPN fails on, or
 * does not know, is skipped; the rest still update.
 */
async function refreshGamesById(
  store: ScoreStore,
  dueGames: BowlGameRow[],
  fetchOne: (espnGameId: string) => Promise<EspnGameSnapshot | null>
): Promise<{ updated: Map<string, GamePatch>; failed: boolean }> {
  const replies = await Promise.allSettled(dueGames.map((g) => fetchOne(g.espn_game_id!)))
  const updated = new Map<string, GamePatch>()
  let failed = false
  for (const [i, reply] of replies.entries()) {
    const row = dueGames[i]
    if (reply.status === 'rejected' || reply.value === null) {
      if (reply.status === 'rejected') {
        console.error(`Squares score refresh: ESPN fetch failed for game ${row.espn_game_id}`, reply.reason)
      }
      failed = true
      continue
    }
    const patch = changedFields(row, espnScorePatch(reply.value, Boolean(row.pays_halftime), true))
    if (!patch) continue
    await store.updateGame(row.id, patch)
    updated.set(row.id, patch)
  }
  return { updated, failed }
}

/** The part of a patch that differs from the row (a kickoff time by instant); null when nothing does. */
function changedFields(row: BowlGameRow, patch: GamePatch | null): GamePatch | null {
  if (!patch) return null
  const changed = Object.fromEntries(
    Object.entries(patch).filter(([key, value]) =>
      key === 'game_time'
        ? !sameInstant(row.game_time, value as string | null)
        : row[key as keyof BowlGameRow] !== value
    )
  ) as GamePatch
  return Object.keys(changed).length > 0 ? changed : null
}

const GAME_COLUMNS =
  'id, espn_game_id, game_name, home_team, away_team, round, game_time, display_order, status, ' +
  'home_score, away_score, q1_home_score, q1_away_score, halftime_home_score, halftime_away_score, ' +
  'q3_home_score, q3_away_score, current_period, current_clock, pays_halftime, included'

/** ScoreStore backed by the service-role client. */
export function supabaseScoreStore(admin: SupabaseClient<Database>): ScoreStore {
  const check = (error: { message: string } | null, what: string) => {
    if (error) throw new Error(`Squares score refresh: ${what}: ${error.message}`)
  }

  return {
    async getPool(sqPoolId) {
      const { data: sqPool, error } = await admin
        .from('sq_pools')
        .select('id, pool_id, event_type, mode, numbers_locked, row_numbers, col_numbers, grid_size, reverse_scoring, scores_synced_at, scores_failed_at')
        .eq('id', sqPoolId)
        .maybeSingle()
      if (error) console.error('Squares score refresh: could not read the pool:', error.message)
      if (!sqPool) return null
      const { data: pool } = await admin.from('pools').select('status').eq('id', sqPool.pool_id).maybeSingle()
      return {
        id: sqPool.id,
        event_type: sqPool.event_type,
        mode: sqPool.mode,
        pool_status: pool?.status ?? null,
        numbers_locked: sqPool.numbers_locked ?? false,
        row_numbers: sqPool.row_numbers,
        col_numbers: sqPool.col_numbers,
        grid_size: toGridSize(sqPool.grid_size),
        reverse_scoring: sqPool.reverse_scoring ?? false,
        scores_synced_at: sqPool.scores_synced_at ?? null,
        scores_failed_at: sqPool.scores_failed_at ?? null,
      }
    },

    async getGames(sqPoolId) {
      const { data, error } = await admin
        .from('sq_games')
        .select(GAME_COLUMNS)
        .eq('sq_pool_id', sqPoolId)
        .order('display_order')
      // 42703 = undefined column: the bowl-season migration is not applied yet, so
      // the pool cannot have bowl-season games either. Nothing to refresh.
      if (error?.code === '42703') return []
      check(error, 'reading games')
      return (data ?? []) as unknown as BowlGameRow[]
    },

    async claim(sqPoolId, now, intervalMs) {
      const cutoff = new Date(now.getTime() - intervalMs).toISOString()
      // One UPDATE: only one caller per interval can match the row
      const { data, error } = await admin
        .from('sq_pools')
        .update({ scores_synced_at: now.toISOString() })
        .eq('id', sqPoolId)
        .or(`scores_synced_at.is.null,scores_synced_at.lt.${cutoff}`)
        .select('id')
      check(error, 'claiming the refresh')
      return (data?.length ?? 0) > 0
    },

    async markFailed(sqPoolId, at) {
      // Only a note for the home page: failing to write it must not cost anyone their winner
      const { error } = await admin.from('sq_pools').update({ scores_failed_at: at }).eq('id', sqPoolId)
      if (error) console.error('Squares score refresh: could not note the check:', error.message)
    },

    async updateGame(gameId, patch) {
      const { error } = await admin.from('sq_games').update(patch).eq('id', gameId)
      check(error, 'updating a game')
    },

    async getSquares(sqPoolId) {
      const { data, error } = await admin
        .from('sq_squares')
        .select('id, row_index, col_index, participant_name')
        .eq('sq_pool_id', sqPoolId)
      check(error, 'reading squares')
      return data ?? []
    },

    async getWinners(gameIds) {
      if (gameIds.length === 0) return []
      const { data, error } = await admin
        .from('sq_winners')
        .select('sq_game_id, square_id, win_type')
        .in('sq_game_id', gameIds)
      check(error, 'reading winners')
      return data ?? []
    },

    async replaceWinners(gameId, winners) {
      const { error } = await admin.rpc('replace_sq_game_winners', {
        p_sq_game_id: gameId,
        p_winners: winners as unknown as Json[],
      })
      check(error, 'saving winners')
    },
  }
}

/**
 * Refresh a pool's scores without ever failing the page that asked: any error
 * (ESPN, database, a missing migration) is logged and the page renders what it has.
 */
export async function refreshBowlSeasonScoresSafely(
  admin: SupabaseClient<Database>,
  sqPoolId: string
): Promise<RefreshResult | null> {
  try {
    return await refreshBowlSeasonScores(supabaseScoreStore(admin), sqPoolId)
  } catch (error) {
    console.error('Squares score refresh failed', error)
    return null
  }
}
