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

/** Which games "Load games from ESPN" adds: the 11 playoff games, or every bowl as well. */
export type LoadScope = 'playoff' | 'all'

export function isLoadScope(value: unknown): value is LoadScope {
  return value === 'playoff' || value === 'all'
}

const PLAYOFF_ROUNDS = new Set(['cfp_r1', 'cfp_qf', 'cfp_sf', 'cfp_final'])

export function isPlayoffRound(round: string): boolean {
  return PLAYOFF_ROUNDS.has(round)
}

/** A team slot ESPN (or the commissioner) has not filled in yet. */
function isTbd(team: string | null | undefined): boolean {
  const name = (team ?? '').trim()
  return name === '' || name.toUpperCase() === TBD_TEAM
}

/**
 * Whether either team is still a placeholder. Such a game is a row waiting for
 * its teams: it is never started or scored, by ESPN or by hand.
 */
export function hasTbdTeam(game: { home_team: string | null; away_team: string | null }): boolean {
  return isTbd(game.home_team) || isTbd(game.away_team)
}

/**
 * What a college postseason pool is, read from the games that count in it:
 * only playoff games = a College Football Playoff pool; any bowl = a
 * bowl-season pool; nothing loaded yet = undecided (promise neither).
 */
export type PostseasonKind = 'playoff' | 'bowl_season' | 'undecided'

export function postseasonKind(
  games: Array<{ round: string; included?: boolean | null }> | null | undefined
): PostseasonKind {
  const counted = (games ?? []).filter(isIncluded)
  if (counted.length === 0) return 'undecided'
  return counted.every((g) => isPlayoffRound(g.round)) ? 'playoff' : 'bowl_season'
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
 * teams become known: a game whose teams are still TBD is a placeholder row, and
 * a later run fills that same row in.
 *
 * `scope` decides only what gets ADDED: 'playoff' adds the playoff games,
 * 'all' adds every bowl as well. Games already in the pool are always kept and
 * brought up to date, whatever the scope, so a playoff-only pool can take the
 * bowls later and a pool with bowls is not stripped by a playoff-only run.
 *
 * A playoff-only load starts the championship on "final plus halftime" and
 * every other game on "final only"; the wider load starts every game on final
 * only. Either way the commissioner can change each game until kickoff.
 *
 * It never touches scores (the score refresh owns those), never changes the
 * halftime choice of a game already loaded, and only ever turns `included` off,
 * for a game ESPN reports canceled. A game that has kicked off keeps its teams
 * and time.
 */
export function planGameLoad(
  existing: BowlGameRow[],
  espnGames: PostseasonGame[],
  options: { scope: LoadScope; now?: Date }
): GameLoadPlan {
  const { scope, now = new Date() } = options
  const byEspnId = new Map(existing.filter((g) => g.espn_game_id).map((g) => [g.espn_game_id!, g]))
  const plan: GameLoadPlan = { inserts: [], updates: [], unchanged: 0 }

  // Numbered by kickoff across the whole season, not just the games being added,
  // so bowls added to a playoff-only pool later slot in without renumbering it
  ;[...espnGames].sort(byKickoff).forEach((espn, index) => {
    const displayOrder = index + 1
    const row = byEspnId.get(espn.espn_game_id)

    if (!row) {
      if (scope === 'playoff' && !isPlayoffRound(espn.round)) return
      plan.inserts.push({
        espn_game_id: espn.espn_game_id,
        game_name: espn.game_name,
        home_team: espn.home_team,
        away_team: espn.away_team,
        round: espn.round,
        game_time: espn.game_time,
        display_order: displayOrder,
        status: 'scheduled',
        pays_halftime: scope === 'playoff' && espn.round === 'cfp_final',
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
    } else {
      // Past kickoff nothing moves, except that a slot still TBD takes its team
      if (isTbd(row.home_team) && !isTbd(espn.home_team)) patch.home_team = espn.home_team
      if (isTbd(row.away_team) && !isTbd(espn.away_team)) patch.away_team = espn.away_team
    }
    if (espn.canceled && row.status === 'scheduled' && isIncluded(row)) patch.included = false

    if (Object.keys(patch).length > 0) plan.updates.push({ id: row.id, patch })
    else plan.unchanged++
  })

  return plan
}

/** Whether two stored times are the same instant, however each is written; two nulls are. */
export function sameInstant(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b
  return new Date(a).getTime() === new Date(b).getTime()
}

/** How long before kickoff a game starts counting as "about to be live". */
const PREGAME_WINDOW_MS = 5 * 60 * 1000

/**
 * Whether a view of a College Football pool should call ESPN: only when an
 * included game is live or due to have started, or a finished game that pays
 * halftime is still missing its halftime score. A pool whose games are all days
 * away costs nothing.
 */
export function needsEspnRefresh(games: BowlGameRow[], now: Date = new Date()): boolean {
  return games.some((g) => {
    if (!g.espn_game_id || !isIncluded(g)) return false
    if (g.status === 'final') {
      return Boolean(g.pays_halftime) && (g.halftime_home_score === null || g.halftime_away_score === null)
    }
    return isLiveOrDue(g, now)
  })
}

/**
 * Whether ESPN should be asked about this one game: it is included, linked to
 * an ESPN game, not final, and in progress or due to kick off within five
 * minutes (or past its kickoff). A game with no kickoff time that has not
 * started is not due.
 */
export function isLiveOrDue(
  game: Pick<BowlGameRow, 'espn_game_id' | 'included' | 'status' | 'game_time'>,
  now: Date = new Date()
): boolean {
  if (!game.espn_game_id || !isIncluded(game) || game.status === 'final') return false
  if (game.status === 'in_progress') return true
  return game.game_time !== null && new Date(game.game_time).getTime() - PREGAME_WINDOW_MS <= now.getTime()
}

/** How often a pool waiting on TBD teams asks ESPN for them. */
export const TEAM_FILL_INTERVAL_MS = 30 * 60 * 1000

/**
 * Whether this is the first refresh in a new half-hour slot of the clock since
 * the pool's sync stamp (or the pool was never synced). Slots rather than "30
 * minutes since the last one" because the pool's one sync stamp is also moved
 * by refreshes that never call ESPN, or that call it about other games.
 */
function slowSlotDue(lastSyncedAt: string | null, now: Date): boolean {
  if (!lastSyncedAt) return true
  const slot = (ms: number) => Math.floor(ms / TEAM_FILL_INTERVAL_MS)
  return slot(now.getTime()) > slot(new Date(lastSyncedAt).getTime())
}

/** How long past its kickoff a game ESPN still calls scheduled is asked about every minute. */
const OVERDUE_KICKOFF_MS = 30 * 60 * 1000

/**
 * NFL playoffs and March Madness: whether a view of the pool should ask ESPN
 * about this one linked, included game that is not final.
 * - Every minute: in progress, or its kickoff is from five minutes ahead to 30
 *   minutes past.
 * - Once per half-hour slot (as `teamFillDue`): no kickoff time known yet (rows
 *   linked before the link wrote one), or ESPN still calls it scheduled more than
 *   30 minutes past its kickoff (postponed or delayed). The reply writes ESPN's
 *   kickoff time, so such a game moves to the every-minute rule once ESPN has one.
 * College Football uses `needsEspnRefresh` and `teamFillDue` instead.
 */
export function perGameRefreshDue(
  game: Pick<BowlGameRow, 'espn_game_id' | 'included' | 'status' | 'game_time'>,
  lastSyncedAt: string | null,
  now: Date = new Date()
): boolean {
  if (!game.espn_game_id || !isIncluded(game) || game.status === 'final') return false
  if (game.status === 'in_progress') return true
  const kickoff = game.game_time === null ? NaN : new Date(game.game_time).getTime()
  if (Number.isNaN(kickoff)) return slowSlotDue(lastSyncedAt, now)
  if (kickoff - PREGAME_WINDOW_MS > now.getTime()) return false
  if (now.getTime() - kickoff > OVERDUE_KICKOFF_MS) return slowSlotDue(lastSyncedAt, now)
  return true
}

/**
 * Whether a view of the pool should ask ESPN for teams it does not know yet,
 * so playoff slots fill in as rounds finish without the commissioner pressing
 * anything. Due once per half-hour slot of the clock: the first refresh in a
 * new slot goes to ESPN, the rest of that slot does not. (Slots rather than
 * "30 minutes since the last one" because the pool's one sync stamp is also
 * moved by refreshes that never call ESPN.)
 */
export function teamFillDue(games: BowlGameRow[], lastSyncedAt: string | null, now: Date = new Date()): boolean {
  const waiting = games.some(
    (g) => Boolean(g.espn_game_id) && isIncluded(g) && (g.status ?? 'scheduled') === 'scheduled' && hasTbdTeam(g)
  )
  return waiting && slowSlotDue(lastSyncedAt, now)
}

/**
 * The score changes a fresh ESPN read implies. Rules:
 * - a game left out is not scored at all
 * - a game already final here is not re-scored (a commissioner's correction
 *   sticks); only its missing period scores are filled in after the fact
 * - a game never goes backwards from in progress to scheduled
 * - until kickoff the teams and kickoff time also follow ESPN, and a game ESPN
 *   reports canceled is left out
 * - a team still TBD here is filled in from ESPN whenever ESPN knows it, and a
 *   game is never started or scored while either team is still unknown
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
      // ESPN says the game has started. A slot we still hold as TBD takes ESPN's
      // team (the first look can come after kickoff); a team already named stays.
      const home = isTbd(row.home_team) ? espn.home_team : row.home_team
      const away = isTbd(row.away_team) ? espn.away_team : row.away_team
      // Still unknown on both sides: leave the placeholder alone rather than score it
      if (hasTbdTeam({ home_team: home, away_team: away })) continue
      set('home_team', home)
      set('away_team', away)
      set('status', espn.status)
      // A reply that leaves a score out never blanks the one we hold
      if (espn.home_score !== null && espn.away_score !== null) {
        set('home_score', espn.home_score)
        set('away_score', espn.away_score)
      }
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
