'use client'

import Link from 'next/link'
import { useViewerZone } from '@/components/local-time'
import { dayKey, fmtClockZone, fmtDayHeading } from '@/lib/display-time'
import type { HistoryDetail, HistoryLine } from '@/lib/history/lines'

/** The old and new values under a line, each thing named once. */
function Values({ details }: { details: HistoryDetail[] }) {
  const items: Array<{ item: string | null; values: HistoryDetail[] }> = []
  for (const d of details) {
    const last = items[items.length - 1]
    if (last && last.item === d.item && d.field) last.values.push(d)
    else items.push({ item: d.item, values: d.field ? [d] : [] })
  }
  return (
    <ul className="mb-2 space-y-1 border-y border-rule bg-paper-shade px-3 py-2">
      {items.map(({ item, values }, i) => (
        <li key={i} className="break-words">
          {item && <span className="font-semibold">{item} </span>}
          {values.map((v) => `${v.field}: ${v.to}${v.from === null ? '' : ` (was ${v.from})`}`).join('. ')}
        </li>
      ))}
    </ul>
  )
}

/** Every change, under the viewer's own days. */
export function HistoryList({ lines }: { lines: HistoryLine[] }) {
  const zone = useViewerZone()
  const days = new Map<string, HistoryLine[]>()
  for (const line of lines) days.set(dayKey(line.at, zone), [...(days.get(dayKey(line.at, zone)) ?? []), line])
  return (
    <div className="space-y-6">
      {[...days].map(([day, ofDay]) => {
        const heading = fmtDayHeading(ofDay[0].at, zone)
        return (
          <section key={day} aria-label={heading}>
            <h2 className="text-base font-bold">{heading}</h2>
            <ul className="mt-2 divide-y divide-rule border-y border-rule">
              {ofDay.map((line) => (
                <li key={line.id} className="py-2">
                  <p className="break-words"><span className="font-semibold">{line.who}</span> {line.text}</p>
                  <p className="flex flex-wrap items-center gap-x-1 text-ink-muted">
                    <span>
                      {line.poolId
                        ? <Link href={`/pools/${line.poolId}`} className="inline-flex min-h-11 items-center underline decoration-rule-strong underline-offset-4 hover:decoration-ink md:min-h-0">{line.place}</Link>
                        : line.place},
                    </span>{' '}
                    <time dateTime={line.at} className="whitespace-nowrap">{fmtClockZone(line.at, zone)}</time>
                  </p>
                  {line.details.length > 0 && (
                    <details>
                      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-ledger underline underline-offset-4 md:min-h-8">What changed</summary>
                      <Values details={line.details} />
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
