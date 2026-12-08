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
