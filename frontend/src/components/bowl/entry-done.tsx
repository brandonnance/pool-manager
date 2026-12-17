import { useEffect, useRef } from 'react'
import { LocalTime } from '@/components/local-time'
import { cn } from '@/lib/utils'
import { Button, buttonVariants } from '@/components/ui/button'
import { Stamp } from '@/components/brand/stamp'
import { sheetHeadingClass } from '@/components/brand/public-shell'

/**
 * The screen after an entry is in: the stamp and entry name, where the confirmation went,
 * when everyone's picks show, the champion and tiebreaker, "Add another entry", and the
 * whole pick list. Takes focus (and the top of the page) when it appears.
 */
export function EntryDone({
  entryName,
  email,
  emailed,
  champion,
  tiebreaker,
  lockAt,
  picks,
  onAnother,
  entriesHref,
}: {
  entryName: string
  email: string
  emailed: boolean
  champion: string
  tiebreaker: number
  lockAt: string
  picks: Array<{ game: string; team: string }>
  onAnother: () => void
  /** The entrant's own entries page, from the private link; the public page has none. */
  entriesHref?: string
}) {
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    window.scrollTo({ top: 0 })
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <section aria-labelledby="done-heading" className="rounded-md border border-rule bg-paper p-4 shadow-sheet sm:p-6">
      <h2 id="done-heading" ref={headingRef} tabIndex={-1} className="flex flex-col items-start gap-4 outline-none">
        <Stamp className="text-[1.75rem]">Entry in</Stamp>
        <span className="sr-only">: </span>
        <span className={`${sheetHeadingClass} max-w-full break-words`}>{entryName}</span>
      </h2>

      <div className="mt-3 max-w-[60ch] space-y-2 break-words">
        {emailed ? (
          <p>
            A copy of these picks and a private link are on the way to <b>{email}</b>. The link shows all of your
            entries. Check your spam or junk folder if it doesn&apos;t show up within a minute.
          </p>
        ) : (
          <p>Your entry is saved, but the confirmation email didn&apos;t go out. The commissioner can re-send it.</p>
        )}
        <p>Everyone&apos;s picks stay hidden until entries close on <LocalTime at={lockAt} />.</p>
        <p>
          Champion pick: <b>{champion}</b>. Tiebreaker: <b className="tabular-nums">{tiebreaker}</b> total points.
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="button" onClick={onAnother}>Add another entry</Button>
        {entriesHref && (
          // A plain link, so the entries page is fetched from the server and shows this entry.
          <a href={entriesHref} className={buttonVariants({ variant: 'outline' })}>
            See all your entries
          </a>
        )}
      </div>

      <h3 className="sr-only">Your picks</h3>
      <PickList picks={picks} />
    </section>
  )
}

/** A pick list (game → team), as the done screen and the my-entries page both show it. */
export function PickList({
  picks,
  id,
  className,
}: {
  picks: Array<{ game: string; team: string }>
  id?: string
  className?: string
}) {
  return (
    // Columns follow the list's own width: up to three, each at least 16rem (one on phones, two
    // from a ~536px list, three from ~816px), read down each column; a row never splits across two.
    <ul id={id} className={cn('mt-4 [columns:16rem_3] gap-x-6 text-sm', className)}>
      {picks.map((p, i) => (
        <li key={i} className="flex break-inside-avoid items-baseline justify-between gap-3 border-b border-rule py-1">
          <span className="min-w-0 break-words text-ink-muted">{p.game}</span>
          <b className="shrink-0 whitespace-nowrap text-right">{p.team}</b>
        </li>
      ))}
    </ul>
  )
}
