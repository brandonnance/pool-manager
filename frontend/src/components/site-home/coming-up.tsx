'use client'

import { useViewerZone } from '@/components/local-time'
import { dayKey, fmtClockZone, fmtShortDay } from '@/lib/display-time'
import type { HomeMoment } from '@/lib/pools/site-home'

const DAY_MS = 24 * 3_600_000

/** The next moments across every pool. "Today" and "Tomorrow" are the viewer's own days. */
export function ComingUp({ moments, now }: { moments: HomeMoment[]; now: string }) {
  const zone = useViewerZone()
  if (moments.length === 0) return <p className="text-ink-muted">Nothing is coming up.</p>
  const today = dayKey(now, zone)
  const tomorrow = dayKey(new Date(Date.parse(now) + DAY_MS).toISOString(), zone)
  const dayOf = (at: string) => {
    const day = dayKey(at, zone)
    return day === today ? 'Today' : day === tomorrow ? 'Tomorrow' : fmtShortDay(at, zone)
  }
  return (
    <ul className="divide-y divide-rule border-y border-rule">
      {moments.map((m) => (
        <li key={`${m.poolId} ${m.text}`} className="flex gap-4 py-2">
          <time dateTime={m.at} className="w-24 shrink-0">
            <span className="block font-semibold">{dayOf(m.at)}</span>
            <span className="block text-ink-muted">{fmtClockZone(m.at, zone)}</span>
          </time>
          <div className="min-w-0 break-words">
            {m.text}
            <span className="block text-ink-muted">{m.poolName}</span>
          </div>
        </li>
      ))}
    </ul>
  )
}
