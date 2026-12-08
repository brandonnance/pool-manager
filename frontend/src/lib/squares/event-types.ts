/**
 * sq_pools.event_type value for a college football postseason pool: one grid
 * covering the College Football Playoff, or every bowl as well. Which of the two
 * a pool is comes from the games loaded into it (see postseasonKind), not from here.
 *
 * It rides on 'custom', which sq_pools_event_type_check already allows and
 * nothing else in the app uses, so creating one needs no database change.
 */
export const BOWL_SEASON_EVENT_TYPE = 'custom'

export function isBowlSeason(eventType: string | null | undefined): boolean {
  return eventType === BOWL_SEASON_EVENT_TYPE
}

/** sq_pools.event_type values whose games are read from ESPN one by one, and the league each reads. */
export const NFL_PLAYOFFS_EVENT_TYPE = 'nfl_playoffs'
export const MARCH_MADNESS_EVENT_TYPE = 'march_madness'

/**
 * The ESPN league a pool's linked games are looked up in by id: the NFL for an
 * NFL playoffs pool, men's college basketball for March Madness. Null for any
 * other pool (college football reads the whole postseason at once instead;
 * single-game pools are scored by hand).
 */
export function perGameEspnSport(eventType: string | null | undefined): 'nfl' | 'ncaab' | null {
  if (eventType === NFL_PLAYOFFS_EVENT_TYPE) return 'nfl'
  if (eventType === MARCH_MADNESS_EVENT_TYPE) return 'ncaab'
  return null
}

/**
 * The one rule for whether a pool's games are linked to ESPN one by one: each
 * linked game takes ESPN's team names in ESPN's order and can be synced by its
 * ESPN id. NFL playoffs and March Madness pools, never a single-game pool
 * (told by its mode, whatever its event type says). College Football games take
 * their ids from "Load games from ESPN" and follow their own refresh rules.
 */
export function linksGamesToEspnById(pool: {
  mode?: string | null
  event_type?: string | null
}): boolean {
  return pool.mode !== 'single_game' && perGameEspnSport(pool.event_type) !== null
}

/**
 * Whether a pool's scores refresh from ESPN on their own while anyone views it:
 * College Football, NFL playoffs and March Madness pools. A single-game pool
 * (event type 'single_game') is scored by hand.
 */
export function refreshesFromEspn(eventType: string | null | undefined): boolean {
  return isBowlSeason(eventType) || perGameEspnSport(eventType) !== null
}

/**
 * Whether viewing a pool refreshes its scores from ESPN: the page's own server
 * render asks once, and the open page asks about once a minute. Only a pool whose
 * scores come from ESPN (`refreshesFromEspn`), never a single-game pool (told by
 * its mode), and not once the pool is completed.
 */
export function refreshesScoresOnView(
  pool: { mode?: string | null; event_type?: string | null },
  poolStatus: string | null | undefined
): boolean {
  return refreshesFromEspn(pool.event_type) && pool.mode !== 'single_game' && poolStatus !== 'completed'
}
