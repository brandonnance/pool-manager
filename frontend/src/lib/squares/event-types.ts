/**
 * sq_pools.event_type value for a college football bowl-season pool: one grid
 * covering every bowl and every playoff game.
 *
 * It rides on 'custom', which sq_pools_event_type_check already allows and
 * nothing else in the app uses, so creating one needs no database change.
 */
export const BOWL_SEASON_EVENT_TYPE = 'custom'

export function isBowlSeason(eventType: string | null | undefined): boolean {
  return eventType === BOWL_SEASON_EVENT_TYPE
}
