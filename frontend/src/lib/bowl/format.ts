// Bowl Buster: which zone a game's calendar day is read in. Every other time rule is lib/display-time.ts.

/**
 * ESPN parks a game whose time isn't set yet at midnight Eastern on its date
 * (`2027-01-01T05:00Z` with `timeValid: false`). Read further west that is the night
 * before, so a time-TBD game's calendar day is always read in Eastern.
 */
const TBD_DATE_TIMEZONE = 'America/New_York'

/** The viewer's zone, or Eastern while the game's time is not set. */
export const dayZone = (timeTbd: boolean, viewerZone: string) => (timeTbd ? TBD_DATE_TIMEZONE : viewerZone)
