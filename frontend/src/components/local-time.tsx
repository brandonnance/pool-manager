'use client'

import { useSyncExternalStore } from 'react'
import { SITE_TIMEZONE, fmtDate, fmtDayAt, fmtMoment, fmtShortDay, fmtWeekdayClock } from '@/lib/display-time'

const never = () => () => {}
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || SITE_TIMEZONE
const serverZone = () => SITE_TIMEZONE

/**
 * The viewer's time zone. Eastern on the server and in the browser's first render, then the
 * viewer's own straight after, so the two renders always say the same thing.
 */
export function useViewerZone(): string {
  return useSyncExternalStore(never, browserZone, serverZone)
}

const FORMATS = { moment: fmtMoment, dayAt: fmtDayAt, weekday: fmtWeekdayClock, day: fmtShortDay, date: fmtDate }

/**
 * One moment, in the viewer's own zone. For server components, and anywhere a time stands alone:
 * `moment` "Sat, Dec 12 at 11:00 AM CT", `dayAt` "Sunday at 12:00 PM CT", `weekday` "Sun 12:00 PM CT",
 * `day` "Sat, Dec 12", `date` "12/12/2026".
 */
export function LocalTime({ at, as = 'moment', className }: { at: string; as?: keyof typeof FORMATS; className?: string }) {
  return <time dateTime={at} className={className}>{FORMATS[as](at, useViewerZone())}</time>
}
