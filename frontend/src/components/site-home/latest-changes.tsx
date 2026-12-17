import Link from 'next/link'
import { LocalTime } from '@/components/local-time'
import type { LatestChange } from '@/lib/data/history'

/** The last few changes anyone signed in has made. Null when they could not be read. */
export function LatestChanges({ changes }: { changes: LatestChange[] | null }) {
  if (changes === null) return <p className="text-ink-muted">The changes could not be read just now.</p>
  if (changes.length === 0) return <p className="text-ink-muted">Nothing yet. Every change someone signed in makes shows up here.</p>
  return (
    <>
      <ul className="divide-y divide-rule border-y border-rule">
        {changes.map((c) => (
          <li key={c.id} className="break-words py-2">
            <span className="font-semibold">{c.who}</span> {c.text}
            {/* The time goes to the next line whole when it does not fit beside the name */}
            <span className="flex flex-wrap items-center gap-x-1 text-ink-muted">
              <span>
                {c.poolId
                  ? <Link href={`/pools/${c.poolId}`} className="inline-flex min-h-11 items-center underline decoration-rule-strong underline-offset-4 hover:decoration-ink md:min-h-0">{c.place}</Link>
                  : c.place},
              </span>{' '}
              <LocalTime at={c.at} className="whitespace-nowrap" />
            </span>
          </li>
        ))}
      </ul>
      <Link href="/admin/history" className="mt-2 inline-flex min-h-11 items-center font-semibold text-ledger underline underline-offset-4">See all changes</Link>
    </>
  )
}
