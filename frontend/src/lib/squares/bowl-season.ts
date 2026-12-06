/**
 * Bowl-season squares: the pure rules for loading games from ESPN, leaving a
 * game out, the per-game halftime switch and refreshing scores. No database
 * or network here; lib/squares/refresh-scores.ts and the API routes apply the plans.
 */

import { TBD_TEAM, type PostseasonGame } from './espn-postseason'

/** The sq_games columns these rules read. */
export interface BowlGameRow {
  id: string
  espn_game_id: string | null
  game_name: string
  home_team: string
  away_team: string
  round: string
  game_time: string | null
  display_order: number | null
  status: string | null
  home_score: number | null
  away_score: number | null
  q1_home_score: number | null
  q1_away_score: number | null
  halftime_home_score: number | null
  halftime_away_score: number | null
  q3_home_score: number | null
  q3_away_score: number | null
  current_period: number | null
  current_clock: string | null
  pays_halftime: boolean | null
  /** undefined before the column exists: treated as included */
  included?: boolean | null
}

export type GamePatch = Partial<Omit<BowlGameRow, 'id' | 'espn_game_id' | 'included'>> & {
  included?: boolean
}

export interface NewGame {
  espn_game_id: string
  game_name: string
  home_team: string
  away_team: string
  round: string
  game_time: string
  display_order: number
  status: 'scheduled'
  pays_halftime: boolean
  included: boolean
}

/** A game counts unless the commissioner left it out. */
export function isIncluded(game: { included?: boolean | null }): boolean {
  return game.included !== false
}

/**
 * Whether a game has kicked off. Leaving a game out and its halftime switch are
 * both locked from this point: nobody may change what a game pays after seeing it start.
 * The scheduled time counts even if the status has not caught up yet.
 */
export function hasKickedOff(
  game: { status: string | null; game_time: string | null },
  now: Date = new Date()
): boolean {
  if (game.status === 'in_progress' || game.status === 'final') return true
  if (!game.game_time) return false
  return new Date(game.game_time).getTime() <= now.getTime()
}

/** Games that must all be final before the pool can be completed. */
export function gameCounts(games: Array<{ status: string | null; included?: boolean | null }>) {
  const counted = games.filter(isIncluded)
  const final = counted.filter((g) => g.status === 'final').length
  return {
    total: counted.length,
    final,
    excluded: games.length - counted.length,
    allFinal: counted.length > 0 && final === counted.length,
  }
}

function byKickoff(a: PostseasonGame, b: PostseasonGame): number {
  return a.game_time.localeCompare(b.game_time) || a.espn_game_id.localeCompare(b.espn_game_id)
}

/** ESPN's team name, unless ESPN does not know it yet and we already have one. */
function nextTeam(current: string, fromEspn: string): string {
  return fromEspn === TBD_TEAM ? current : fromEspn
}

export interface GameLoadPlan {
  inserts: NewGame[]
  updates: Array<{ id: string; patch: GamePatch }>
  /** Games already loaded and unchanged */
  unchanged: number
}

/**
 * "Load games from ESPN": add the games the pool does not have and bring the
 * ones it has up to date, matched by ESPN game id. Safe to run again as playoff
 * teams become known.
 *
 * It never touches scores (the score refresh owns those), never changes the
 * commissioner's halftime choice, and only ever turns `included` off, for a game
 * ESPN reports canceled. A game that has kicked off keeps its teams and time.
 */
export function planGameLoad(
  existing: BowlGameRow[],
  espnGames: PostseasonGame[],
  now: Date = new Date()
): GameLoadPlan {
  const byEspnId = new Map(existing.filter((g) => g.espn_game_id).map((g) => [g.espn_game_id!, g]))
  const plan: GameLoadPlan = { inserts: [], updates: [], unchanged: 0 }

  ;[...espnGames].sort(byKickoff).forEach((espn, index) => {
    const displayOrder = index + 1
    const row = byEspnId.get(espn.espn_game_id)

    if (!row) {
      plan.inserts.push({
        espn_game_id: espn.espn_game_id,
        game_name: espn.game_name,
        home_team: espn.home_team,
        away_team: espn.away_team,
        round: espn.round,
        game_time: espn.game_time,
        display_order: displayOrder,
        status: 'scheduled',
        // Halftime starts off for every bowl-season game; the commissioner turns it on per game
        pays_halftime: false,
        included: !espn.canceled,
      })
      return
    }

    const patch: GamePatch = {}
    if (row.display_order !== displayOrder) patch.display_order = displayOrder

    if (!hasKickedOff(row, now)) {
      const home = nextTeam(row.home_team, espn.home_team)
      const away = nextTeam(row.away_team, espn.away_team)
      if (row.game_name !== espn.game_name) patch.game_name = espn.game_name
      if (row.home_team !== home) patch.home_team = home
      if (row.away_team !== away) patch.away_team = away
      if (row.round !== espn.round) patch.round = espn.round
      if (!sameInstant(row.game_time, espn.game_time)) patch.game_time = espn.game_time
    }
    if (espn.canceled && row.status === 'scheduled' && isIncluded(row)) patch.included = false

    if (Object.keys(patch).length > 0) plan.updates.push({ id: row.id, patch })
    else plan.unchanged++
  })

  return plan
}

function sameInstant(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b
  return new Date(a).getTime() === new Date(b).getTime()
}

/** How long before kickoff a game starts counting as "about to be live". */
const PREGAME_WINDOW_MS = 5 * 60 * 1000

/**
 * Whether a view of the pool should call ESPN: only when an included game is
 * live or due to have started, or a finished game that pays halftime is still
 * missing its halftime score. A pool whose games are all days away costs nothing.
 */
export function needsEspnRefresh(games: BowlGameRow[], now: Date = new Date()): boolean {
  return games.some((g) => {
    if (!g.espn_game_id || !isIncluded(g)) return false
    if (g.status === 'final') {
      return Boolean(g.pays_halftime) && (g.halftime_home_score === null || g.halftime_away_score === null)
    }
    if (g.status === 'in_progress') return true
    return g.game_time !== null && new Date(g.game_time).getTime() - PREGAME_WINDOW_MS <= now.getTime()
  })
}

/**
 * The score changes a fresh ESPN read implies. Rules:
 * - a game left out is not scored at all
 * - a game already final here is not re-scored (a commissioner's correction
 *   sticks); only its missing period scores are filled in after the fact
 * - a game never goes backwards from in progress to scheduled
 * - until kickoff the teams and kickoff time also follow ESPN, and a game ESPN
 *   reports canceled is left out
 */
export function planScoreRefresh(
  existing: BowlGameRow[],
  espnGames: PostseasonGame[]
): Array<{ id: string; patch: GamePatch }> {
  const byEspnId = new Map(espnGames.map((g) => [g.espn_game_id, g]))
  const updates: Array<{ id: string; patch: GamePatch }> = []

  for (const row of existing) {
    if (!row.espn_game_id) continue
    const espn = byEspnId.get(row.espn_game_id)
    if (!espn) continue

    const patch: GamePatch = {}
    const set = <K extends keyof GamePatch>(key: K, value: GamePatch[K]) => {
      if (row[key] !== value) patch[key] = value
    }
    /** Period scores are only ever filled in, never blanked */
    const fill = (key: PeriodScoreKey) => {
      if (espn[key] !== null) set(key, espn[key])
    }

    if (!isIncluded(row)) {
      // inert
    } else if (row.status === 'final') {
      PERIOD_SCORE_KEYS.forEach(fill)
    } else if (espn.canceled) {
      if (row.status === 'scheduled') patch.included = false
    } else if (espn.status === 'scheduled') {
      if (row.status === 'scheduled') {
        const home = nextTeam(row.home_team, espn.home_team)
        const away = nextTeam(row.away_team, espn.away_team)
        set('home_team', home)
        set('away_team', away)
        if (!sameInstant(row.game_time, espn.game_time)) patch.game_time = espn.game_time
      }
    } else {
      set('status', espn.status)
      set('home_score', espn.home_score)
      set('away_score', espn.away_score)
      set('current_period', espn.period)
      set('current_clock', espn.clock)
      PERIOD_SCORE_KEYS.forEach(fill)
    }

    if (Object.keys(patch).length > 0) updates.push({ id: row.id, patch })
  }

  return updates
}

type PeriodScoreKey =
  | 'q1_home_score'
  | 'q1_away_score'
  | 'halftime_home_score'
  | 'halftime_away_score'
  | 'q3_home_score'
  | 'q3_away_score'

const PERIOD_SCORE_KEYS: PeriodScoreKey[] = [
  'q1_home_score',
  'q1_away_score',
  'halftime_home_score',
  'halftime_away_score',
  'q3_home_score',
  'q3_away_score',
]

/** One score refresh per pool per this long, however many people are viewing. */
export const SCORE_REFRESH_INTERVAL_MS = 60 * 1000
