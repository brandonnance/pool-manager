'use client'

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { sheetHeadingClass } from '@/components/brand/public-shell'
import type { EntrantView } from '@/lib/bowl/server'
import type { EntryStanding } from '@/lib/bowl/board'
import { ordinal, plain } from '@/lib/bowl/board-view'
import { PickList } from './entry-done'
import { RepickForm } from './repick-form'

type Entry = EntrantView['entries'][number]

const sheetClass = 'rounded-md border border-rule bg-paper p-4 shadow-sheet sm:p-6'

/** The entrant's own entries, oldest first, each on its own sheet. */
export function MyEntries({
  entries, slug, token, version, lockLabel, beforeLock, allowEdits, standings,
}: {
  entries: Entry[]
  slug: string
  token: string
  /** The sheet's version (`sheet?.version ?? ''`), sent with a re-pick. */
  version: string
  /** The lock as a label, `''` when there is no sheet. */
  lockLabel: string
  beforeLock: boolean
  /** With beforeLock: each entry gets an Edit picks button. */
  allowEdits: boolean
  /** After the lock: each entry's place and points, by entry id. An entry not in it shows none. */
  standings?: Record<string, EntryStanding>
}) {
  if (entries.length === 0) {
    return <p className={sheetClass}>You don&apos;t have any entries in this pool.</p>
  }
  return (
    <div className="space-y-6">
      {entries.map(e => <SavedEntry key={e.id} entry={e} slug={slug} token={token} version={version} lockLabel={lockLabel} beforeLock={beforeLock} allowEdits={allowEdits} standing={standings?.[e.id]} />)}
    </div>
  )
}

/**
 * One entry: its name, champion, tiebreaker and pick list. On phones the list starts folded
 * behind a button; from `md` up it is always shown and the button is gone. Both are set by CSS
 * from a state that starts closed, so the server and first render agree at every width.
 */
function SavedEntry({
  entry, slug, token, version, lockLabel, beforeLock, allowEdits, standing,
}: {
  entry: Entry; slug: string; token: string; version: string; lockLabel: string; beforeLock: boolean; allowEdits: boolean; standing?: EntryStanding
}) {
  const [open, setOpen] = useState(false)
  const headingId = `entry-${entry.id}`
  const listId = `entry-${entry.id}-picks`
  const count = entry.picks.length

  return (
    <article id={`entry-card-${entry.id}`} aria-labelledby={headingId} className={sheetClass}>
      <h3 id={headingId} className={`${sheetHeadingClass} max-w-full break-words`}>{entry.entryName}</h3>
      {!beforeLock && standing && (
        <p className="mt-2 font-semibold tabular-nums">
          {ordinal(standing.rank)} of {standing.of} · {plain(standing.total)} points{standing.won ? ' · Winner' : ''}
        </p>
      )}
      <p className="mt-3 max-w-[60ch] break-words">
        {entry.champion && <>Champion pick: <b>{entry.champion}</b>. </>}
        Tiebreaker: <b className="tabular-nums">{entry.tiebreaker}</b> total points.
      </p>

      {beforeLock && entry.needsPick.length > 0 && (
        <RepickForm
          slug={slug} token={token} entryId={entry.id} version={version}
          games={entry.needsPick} lockLabel={lockLabel}
        />
      )}

      {beforeLock && allowEdits && (
        <Button asChild variant="outline" className="mt-4 w-full md:w-auto">
          <Link href={`/bowls/${slug}/e/${token}/edit/${entry.id}`}>Edit picks</Link>
        </Button>
      )}

      {count > 0 && (
        <>
          <Button
            type="button"
            variant="outline"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen(o => !o)}
            className="mt-4 w-full md:hidden"
          >
            {open ? 'Hide picks' : `Show all ${count} ${count === 1 ? 'pick' : 'picks'}`}
            <ChevronDown aria-hidden="true" className={cn('transition-transform', open && 'rotate-180')} />
          </Button>
          <PickList id={listId} picks={entry.picks} className={open ? undefined : 'hidden md:block'} />
        </>
      )}
    </article>
  )
}
