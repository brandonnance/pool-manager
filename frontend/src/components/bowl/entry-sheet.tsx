'use client'

import { useEffect, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { sheetHeadingClass } from '@/components/brand/public-shell'
import { reconcileDraft, type Draft, type Sheet } from '@/lib/bowl/entry-rules'
import { firstUnpicked, sheetProgress, targetId, type SheetField } from '@/lib/bowl/sheet-view'
import { BowlPicks } from './bowl-picks'
import { EntryProgressBar } from './entry-progress-bar'

export interface EntrySheetProps {
  sheet: Sheet
  /** Laid over the saved draft on load. May be a whole existing entry, not just a name and email. */
  initial?: Partial<Draft>
  /** localStorage key for the draft; defaults to `bowl-draft:<slug>`. */
  draftKey?: string
  /** When entries close, in Central ("Sat, Dec 12 at 11:00 AM Central"). */
  lockLabel: string
}

const sheetClass = 'rounded-md border border-rule bg-paper p-4 shadow-sheet sm:p-6'

// Storage can throw (blocked storage, private modes, a full quota); the form works without it.
function readDraft(key: string): Partial<Draft> | null {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as Partial<Draft>) : null
  } catch {
    return null
  }
}

function writeDraft(key: string, draft: Draft): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

/** The public entry sheet: who it's for, every bowl, the playoff, and the progress bar. */
export function EntrySheet({ sheet, initial, draftKey }: EntrySheetProps) {
  const storageKey = draftKey ?? `bowl-draft:${sheet.slug}`

  // The server and the first browser render both show the sheet with only `initial` filled in;
  // the draft saved on this device loads after mount.
  const [draft, setDraft] = useState<Draft>(() => reconcileDraft(initial ?? null, sheet))
  const [saved, setSaved] = useState(true)
  const [website, setWebsite] = useState('') // honeypot: real people never see it, and it is never saved

  useEffect(() => {
    const stored = readDraft(storageKey)
    // The one deliberate re-render after hydration: storage can't be read on the server, and
    // reading it during the first browser render would not match the server's HTML.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(reconcileDraft(initial ? { ...stored, ...initial } : stored, sheet))
  }, [storageKey, sheet, initial])

  // Writes happen on each change, never from an effect: an effect would save the empty
  // first render over the stored draft before it had loaded.
  const update = (change: (d: Draft) => Draft) => {
    const next = change(draft)
    setDraft(next)
    setSaved(writeDraft(storageKey, next))
  }

  const setField = (field: SheetField) => (value: string) => update(d => ({ ...d, [field]: value }))

  const pickBowl = (gameId: string, teamId: string) =>
    update(d => {
      const bowlPicks = { ...d.bowlPicks }
      if (bowlPicks[gameId] === teamId) delete bowlPicks[gameId]
      else bowlPicks[gameId] = teamId
      return { ...d, bowlPicks }
    })

  const progress = useMemo(() => sheetProgress(draft, sheet), [draft, sheet])

  const goToNext = () => {
    const target = firstUnpicked(draft, sheet)
    if (!target) return
    // The bracket and tiebreaker render in the playoff sheet; until they exist, land on the sheet.
    const el = document.getElementById(targetId(target)) ?? document.getElementById('playoff')
    if (!el) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' })
    const focusable = el.matches('input, button') ? el : el.querySelector<HTMLElement>('button:not(:disabled), input')
    focusable?.focus({ preventScroll: true })
  }

  // Task 11 wires this: POST the draft with the sheet's version, the slug and `website`.
  const onSubmit = () => {}

  return (
    <>
      <div className="space-y-6">
        <section aria-labelledby="who-heading" className={sheetClass}>
          <h2 id="who-heading" className={sheetHeadingClass}>Who&apos;s this for?</h2>
          <p className="mt-1 max-w-[70ch] text-sm text-ink-muted">
            Your picks are emailed back to you with a private link. Want more than one entry? Submit this one, then add
            another with the same email.
          </p>

          <div className="mt-4 grid gap-3.5 min-[700px]:grid-cols-3">
            <TextField
              field="name" label="Your name" value={draft.name} onChange={setField('name')}
              placeholder="e.g. Pat Smith" autoComplete="name" autoCapitalize="words" maxLength={60}
            />
            <TextField
              field="email" label="Email" value={draft.email} onChange={setField('email')}
              placeholder="e.g. pat@example.com" type="email" autoComplete="email" autoCapitalize="none"
              spellCheck={false} maxLength={254}
            />
            <TextField
              field="entryName" label="Entry name" value={draft.entryName} onChange={setField('entryName')}
              placeholder="e.g. Hail Mary Hank" autoComplete="off" autoCapitalize="words" maxLength={40}
            />
          </div>

          {/* Honeypot for bots: hidden from sight, from the keyboard and from assistive tech. */}
          <div aria-hidden="true" className="sr-only">
            <label htmlFor="bowl-website">Website</label>
            <input
              id="bowl-website" name="website" type="text" tabIndex={-1} autoComplete="off"
              value={website} onChange={e => setWebsite(e.target.value)}
            />
          </div>

          <details className="group mt-4 border-t border-rule pt-1 text-sm">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-bold [&::-webkit-details-marker]:hidden">
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
              How scoring works
            </summary>
            <ul className="mb-1 list-disc space-y-1 pl-5 marker:text-ink-muted">
              <li className="max-w-[70ch]">Pick the winner of every game. Right, you gain the final margin. Wrong, you lose it.</li>
              <li className="max-w-[70ch]">
                Fill out the whole playoff bracket now. If a team you carried forward is already out, you lose that
                game&apos;s margin no matter who wins.
              </li>
              <li className="max-w-[70ch]">Most points after the national championship wins.</li>
            </ul>
          </details>
        </section>

        <section aria-labelledby="bowls-heading" className={sheetClass}>
          <h2 id="bowls-heading" className={sheetHeadingClass}>The bowls</h2>
          <p className="mt-1 text-sm text-ink-muted">
            {sheet.bowls.length} {sheet.bowls.length === 1 ? 'game' : 'games'}, in the order they&apos;re played.
          </p>
          <BowlPicks bowls={sheet.bowls} picks={draft.bowlPicks} onPick={pickBowl} />
        </section>

        <section id="playoff" aria-labelledby="playoff-heading" className={sheetClass}>
          <h2 id="playoff-heading" className={sheetHeadingClass}>The playoff</h2>
          <p className="mt-1 max-w-[70ch] text-sm text-ink-muted">
            Pick each round and your winners move forward. Change an early pick and only the later picks that relied on
            it are cleared.
          </p>
          <p className="mt-4 text-ink-muted">Bracket goes here</p>
        </section>
      </div>

      <EntryProgressBar progress={progress} saved={saved} onNext={goToNext} onSubmit={onSubmit} />
    </>
  )
}

/** A labelled 44px, 16px-text input (16px keeps iOS from zooming the page on focus). */
function TextField({
  field,
  label,
  value,
  onChange,
  ...input
}: {
  field: SheetField
  label: string
  value: string
  onChange: (value: string) => void
} & Omit<React.ComponentProps<'input'>, 'id' | 'value' | 'onChange'>) {
  const id = targetId({ kind: 'field', field })
  return (
    <div className="min-w-0">
      <Label htmlFor={id} className="mb-1.5 block text-xs font-semibold uppercase leading-none tracking-[0.06em] text-ink-muted">
        {label}
      </Label>
      <Input
        id={id}
        value={value}
        onChange={e => onChange(e.target.value)}
        className="h-11 text-base md:h-11 md:text-base"
        {...input}
      />
    </div>
  )
}
