// Bowl Buster: times as people read them. Pure, client-safe.
// Everything shown is Central (POOL_TIMEZONE), with one exception: see TBD_DATE_TIMEZONE.

import { POOL_TIMEZONE } from '@/lib/desperation/schedule'

/**
 * ESPN parks a game whose time isn't set yet at midnight Eastern on its date
 * (`2027-01-01T05:00Z` with `timeValid: false`). Read in Central that is 11 PM the
 * night before, so a TBD game's calendar day is read in Eastern instead.
 */
export const TBD_DATE_TIMEZONE = 'America/New_York'

/**
 * Node's ICU and some browsers put a narrow or non-breaking space before AM/PM.
 * Plain spaces keep server and browser output identical (no hydration mismatch).
 */
const plain = (s: string) => s.replace(/[\u202F\u00A0]/g, ' ')

// The sheet formats every game on each render; build each formatter once.
const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(timeZone: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${timeZone}|${JSON.stringify(opts)}`
  let f = formatters.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, ...opts })
    formatters.set(key, f)
  }
  return f
}

const fmt = (iso: string, opts: Intl.DateTimeFormatOptions, timeZone = POOL_TIMEZONE) =>
  plain(formatter(timeZone, opts).format(new Date(iso)))

/** "2026-12-12": the calendar day in `timeZone`, sortable as text. */
export function dayKey(iso: string, timeZone = POOL_TIMEZONE): string {
  const parts = formatter(timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso))
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** "Saturday, Dec 12" (a day heading on the sheet). */
export const fmtDayHeading = (iso: string, timeZone = POOL_TIMEZONE) =>
  fmt(iso, { weekday: 'long', month: 'short', day: 'numeric' }, timeZone)

/** "Sat, Dec 12" (a playoff game's day on the bracket). */
export const fmtShortDay = (iso: string, timeZone = POOL_TIMEZONE) =>
  fmt(iso, { weekday: 'short', month: 'short', day: 'numeric' }, timeZone)

/** "12/27" (a game's date at the head of its column on the full sheet). */
export const fmtMonthDay = (iso: string, timeZone = POOL_TIMEZONE) =>
  fmt(iso, { month: 'numeric', day: 'numeric' }, timeZone)

/** "11:00 AM" Central. */
export const fmtKickoffTime = (iso: string) => fmt(iso, { hour: 'numeric', minute: '2-digit' })

/** "Sat, Dec 12 at 11:00 AM Central" (when entries close). */
export const fmtLockLabel = (iso: string) => `${fmtShortDay(iso)} at ${fmtKickoffTime(iso)} Central`
