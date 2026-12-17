/**
 * Times as people read them. Pure, client-safe.
 *
 * On screen a time is in the viewer's own zone (`useViewerZone`, `<LocalTime>` in
 * `components/local-time.tsx`). Where one zone has to do for everyone (emails, link previews, the
 * server's first render) it is Eastern, `SITE_TIMEZONE`. Every function takes the zone, with no
 * default, so nobody gets one by accident.
 *
 * Display only. The NFL Desperation lock is a rule, worked out in its own zone (`POOL_TIMEZONE`).
 */
export const SITE_TIMEZONE = 'America/New_York'

/**
 * Node's ICU and some browsers put a narrow or non-breaking space before AM/PM.
 * Plain spaces keep server and browser output identical (no hydration mismatch).
 */
const plain = (s: string) => s.replace(/[  ]/g, ' ')

// A game list formats every game on each render; build each formatter once.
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

const fmt = (iso: string, opts: Intl.DateTimeFormatOptions, timeZone: string) =>
  plain(formatter(timeZone, opts).format(new Date(iso)))

const part = (iso: string, opts: Intl.DateTimeFormatOptions, timeZone: string, type: Intl.DateTimeFormatPartTypes) =>
  formatter(timeZone, opts).formatToParts(new Date(iso)).find((p) => p.type === type)?.value ?? ''

/** "ET", "CT", "MT", "PT" all year round; what the browser calls it anywhere else ("GMT+9"). */
export function zoneName(iso: string, timeZone: string): string {
  return part(iso, { timeZoneName: 'short' }, timeZone, 'timeZoneName').replace(/^([ECMP])[SD]T$/, (_, zone) => `${zone}T`)
}

/** "2026-12-12": the calendar day in `timeZone`, sortable as text. */
export function dayKey(iso: string, timeZone: string): string {
  const opts = { year: 'numeric', month: '2-digit', day: '2-digit' } as const
  return (['year', 'month', 'day'] as const).map((type) => part(iso, opts, timeZone, type)).join('-')
}

/** "Saturday, Dec 12" (a day heading). */
export const fmtDayHeading = (iso: string, timeZone: string) => fmt(iso, { weekday: 'long', month: 'short', day: 'numeric' }, timeZone)

/** "Saturday, December 12" (a day heading with room). */
export const fmtLongDay = (iso: string, timeZone: string) => fmt(iso, { weekday: 'long', month: 'long', day: 'numeric' }, timeZone)

/** "Sat, Dec 12" */
export const fmtShortDay = (iso: string, timeZone: string) => fmt(iso, { weekday: 'short', month: 'short', day: 'numeric' }, timeZone)

/** "12/27" */
export const fmtMonthDay = (iso: string, timeZone: string) => fmt(iso, { month: 'numeric', day: 'numeric' }, timeZone)

/** "12/27/2026" */
export const fmtDate = (iso: string, timeZone: string) => fmt(iso, { year: 'numeric', month: 'numeric', day: 'numeric' }, timeZone)

/** "11:00 AM": inside a list whose day or zone is already plain. */
export const fmtClock = (iso: string, timeZone: string) => fmt(iso, { hour: 'numeric', minute: '2-digit' }, timeZone)

/** "11:00 AM CT" */
export const fmtClockZone = (iso: string, timeZone: string) => `${fmtClock(iso, timeZone)} ${zoneName(iso, timeZone)}`

/** "Sun 1:00 PM ET" */
export const fmtWeekdayClock = (iso: string, timeZone: string) => `${fmt(iso, { weekday: 'short' }, timeZone)} ${fmtClockZone(iso, timeZone)}`

/** "Sunday at 1:00 PM ET" */
export const fmtDayAt = (iso: string, timeZone: string) => `${fmt(iso, { weekday: 'long' }, timeZone)} at ${fmtClockZone(iso, timeZone)}`

/** "Sat, Dec 12 at 11:00 AM ET": a time that stands on its own. */
export const fmtMoment = (iso: string, timeZone: string) => `${fmtShortDay(iso, timeZone)} at ${fmtClockZone(iso, timeZone)}`
