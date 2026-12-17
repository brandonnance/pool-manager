'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { flushSync } from 'react-dom'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { sheetHeadingClass } from '@/components/brand/public-shell'
import { useViewerZone } from '@/components/local-time'
import type { Draft, Sheet } from '@/lib/bowl/entry-rules'
import {
  championOf, fieldErrors, firstUnpicked, pickSlot, sheetProgress, targetId,
  type SheetField, type SheetTarget,
} from '@/lib/bowl/sheet-view'
import {
  NO_ERRORS, SUBMIT_FAILED_MESSAGE, SUBMIT_TIMEOUT_MS, SUBMIT_URL, donePicks, editBody, firstErrorTarget, nextEntryDraft,
  normalEntryName, readSubmitResponse, settlesPending, submissionBody, takenMessage, type PlacedErrors, type SubmitOutcome,
} from '@/lib/bowl/submit-view'
import { BowlPicks } from './bowl-picks'
import { BracketPicker, type BracketPick } from './bracket-picker'
import { EntryDone } from './entry-done'
import { BarNotice, EntryProgressBar } from './entry-progress-bar'
import { clearPending, readPending, writePending } from './pending-entry'
import { TextField, fieldLabelClass } from './text-field'
import { useDraft } from './use-draft'
import { WhoFields } from './who-fields'

export interface EntrySheetProps {
  sheet: Sheet
  /** Laid over the saved draft on load. May be a whole existing entry, not just a name and email. */
  initial?: Partial<Draft>
  /** localStorage key for the draft; defaults to `bowl-draft:<slug>`. */
  draftKey?: string
  /** When entries close (ISO) */
  lockAt: string
  /** The entrant's own entries page. When set, the done screen links to it (the private-link flow). */
  entriesHref?: string
  /**
   * Editing a saved entry instead of making a new one: nothing is kept on this device, who it is for
   * can't change, Save changes posts to the entry route, and a save goes back to `entriesHref`.
   * The token is the private link's own; it is only ever sent in the request body.
   */
  edit?: { entryId: string; token: string }
}

const EDIT_URL = '/api/bowl/entry'

const sheetClass = 'rounded-md border border-rule bg-paper p-4 shadow-sheet sm:p-6'

/** The banner above the bar. `staleVersion`: the sheet version the server turned down (offers Reload). */
type Notice = { id: number; message: string; staleVersion?: string }
type DoneEntry = Omit<React.ComponentProps<typeof EntryDone>, 'lockAt' | 'onAnother' | 'entriesHref'>

/** Bring a target to the middle of the screen and focus it: the input itself, or a game's first live team. */
function reveal(target: SheetTarget) {
  const el = document.getElementById(targetId(target))
  if (!el) return
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' })
  const focusable = el.matches('input, button') ? el : el.querySelector<HTMLElement>('button:not(:disabled), input')
  focusable?.focus({ preventScroll: true })
}

/** The public entry sheet: who it's for, every bowl, the playoff, the progress bar, Submit, and the done screen. */
export function EntrySheet({ sheet, initial, draftKey, lockAt, entriesHref, edit }: EntrySheetProps) {
  const timeZone = useViewerZone()
  const { draft, saved, update } = useDraft(sheet, initial, draftKey ?? `bowl-draft:${sheet.slug}`, !edit)
  const [trap, setTrap] = useState('') // honeypot: real people never see it, and it is never saved

  const [visited, setVisited] = useState<Partial<Record<SheetField, true>>>({}) // fields the person has left
  const [placed, setPlaced] = useState<PlacedErrors>(NO_ERRORS) // the server's errors from the last Submit
  const [notice, setNotice] = useState<Notice | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState<DoneEntry | null>(null)

  const inFlight = useRef(false) // one request per press, even before `submitting` re-renders the button
  const notices = useRef(0)
  const noticeRef = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined) // the request's 30-second limit
  const mounted = useRef(false)
  const router = useRouter()
  const [reloading, startReload] = useTransition()

  // A request can outlive the page. Its timer goes with it, and its reply sets no state.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(timer.current)
    }
  }, [])

  const progress = useMemo(() => sheetProgress(draft, sheet), [draft, sheet])
  const ownErrors = useMemo(() => fieldErrors(draft, sheet), [draft, sheet])

  // The server's word first; our own check only once the person has left a field they typed in.
  const errorFor = (f: SheetField) => placed.fields[f] ?? (visited[f] && draft[f] !== '' ? ownErrors[f] : undefined)

  const setField = (field: SheetField, value: string) => {
    update(d => ({ ...d, [field]: value }))
    if (placed.fields[field]) setPlaced(p => ({ ...p, fields: { ...p.fields, [field]: undefined } }))
  }
  const leaveField = (field: SheetField) => {
    if (!visited[field]) setVisited(v => ({ ...v, [field]: true }))
  }

  const pickBowl = (gameId: string, teamId: string) => {
    update(d => {
      const bowlPicks = { ...d.bowlPicks }
      if (bowlPicks[gameId] === teamId) delete bowlPicks[gameId]
      else bowlPicks[gameId] = teamId
      return { ...d, bowlPicks }
    })
    if (placed.games[gameId]) {
      setPlaced(p => {
        const games = { ...p.games }
        delete games[gameId]
        return { ...p, games }
      })
    }
  }

  // The pick is applied to the draft the updater receives (the saved one, if a tap beats its
  // load), not to the bracket that was on screen.
  const pickInBracket = (_next: unknown, { slot, teamId }: BracketPick) => {
    update(d => ({ ...d, bracket: pickSlot(sheet.seeds, d.bracket, slot, teamId) }))
    if (Object.keys(placed.slots).length > 0) setPlaced(p => ({ ...p, slots: {} }))
  }

  const goToNext = () => {
    const target = firstUnpicked(draft, sheet, timeZone)
    if (target) reveal(target)
  }

  /** Show the banner, and move focus to it unless something else (a field with an error) is taking it. */
  const showNotice = (message: string, staleVersion?: string, focus = true) => {
    notices.current += 1
    flushSync(() => setNotice({ id: notices.current, message, staleVersion }))
    if (focus) noticeRef.current?.focus({ preventScroll: true })
  }

  const showErrors = (errors: PlacedErrors) => {
    // Render the messages before moving focus, so the focused field is announced with its error.
    flushSync(() => setPlaced(errors))
    const target = firstErrorTarget(errors, sheet, timeZone)
    if (errors.other.length > 0) showNotice(errors.other.join(' '), undefined, !target)
    if (target) reveal(target)
  }

  /** `pendingBefore`: the pending marker as it stood before this try (see submit-view.ts). */
  const settle = (outcome: SubmitOutcome, sent: Draft, pendingBefore: string | null) => {
    switch (outcome.kind) {
      case 'done': {
        if (edit) {
          router.push(entriesHref ?? '/')
          router.refresh()
          return
        }
        const { picks, champion } = donePicks(sheet, sent, timeZone)
        update(() => nextEntryDraft(sent))
        setVisited({})
        setDone({
          entryName: outcome.entryName ?? sent.entryName.trim(),
          email: sent.email.trim(),
          emailed: outcome.emailed,
          champion,
          tiebreaker: Number(sent.tiebreaker),
          picks,
        })
        return
      }
      case 'invalid':
        return showErrors(outcome.errors)
      case 'taken': {
        const message = takenMessage(outcome.message, pendingBefore, sent.entryName)
        return showErrors({ ...NO_ERRORS, fields: { entryName: message } })
      }
      case 'stale':
        return showNotice(outcome.message, sheet.version)
      case 'refused':
        return showNotice(outcome.message)
      case 'failed':
        return showNotice(SUBMIT_FAILED_MESSAGE)
    }
  }

  const submit = async () => {
    if (inFlight.current) return
    inFlight.current = true
    setSubmitting(true)
    setNotice(null)
    setPlaced(NO_ERRORS)
    const sent = draft
    // Stored, not held in memory, so a try cut off by a reload or a dropped tab still counts.
    // An edit has no marker: the entry already exists, and a lost reply is just tried again.
    const pendingBefore = edit ? null : readPending(sheet.slug)
    if (!edit) writePending(sheet.slug, normalEntryName(sent.entryName))
    const timeout = new AbortController()
    timer.current = setTimeout(() => timeout.abort(), SUBMIT_TIMEOUT_MS)
    let outcome: SubmitOutcome
    try {
      const res = await fetch(edit ? EDIT_URL : SUBMIT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(edit ? editBody(sent, sheet, edit) : submissionBody(sent, sheet, trap)),
        signal: timeout.signal,
      })
      outcome = readSubmitResponse(res.status, await res.json().catch(() => null), sheet)
    } catch {
      outcome = { kind: 'failed' } // no reply, or none within the timeout
    } finally {
      clearTimeout(timer.current)
    }
    if (!edit && settlesPending(outcome)) clearPending(sheet.slug)
    inFlight.current = false
    if (!mounted.current) {
      // Gone from the page: what the reply means for this device's storage still holds (an entry
      // that was saved must not come back looking unsent). State, focus and scrolling are skipped.
      if (outcome.kind === 'done' && !edit) update(() => nextEntryDraft(sent))
      return
    }
    setSubmitting(false)
    settle(outcome, sent, pendingBefore)
  }

  const another = () => {
    flushSync(() => setDone(null))
    window.scrollTo({ top: 0 })
    document.getElementById('who-heading')?.focus({ preventScroll: true })
  }

  if (done) return <EntryDone {...done} lockAt={lockAt} onAnother={another} entriesHref={entriesHref} />

  // A stale-sheet notice goes away once Reload brings a sheet with a new version.
  const shown = notice && (!notice.staleVersion || notice.staleVersion === sheet.version) ? notice : null
  const champion = championOf(sheet.seeds, draft.bracket)

  return (
    <>
      <div className="space-y-6">
        <WhoFields
          className={sheetClass}
          values={draft}
          errors={{ name: errorFor('name'), email: errorFor('email'), entryName: errorFor('entryName') }}
          onChange={setField}
          onBlur={leaveField}
          trap={trap}
          onTrap={setTrap}
          lockedWho={edit ? { name: draft.name } : undefined}
        />

        <section aria-labelledby="bowls-heading" className={sheetClass}>
          <h2 id="bowls-heading" className={sheetHeadingClass}>The bowls</h2>
          <p className="mt-1 text-sm text-ink-muted">
            {sheet.bowls.length} {sheet.bowls.length === 1 ? 'game' : 'games'}, in the order they&apos;re played.
          </p>
          <BowlPicks bowls={sheet.bowls} picks={draft.bowlPicks} onPick={pickBowl} errors={placed.games} />
        </section>

        <section id="playoff" aria-labelledby="playoff-heading" className={sheetClass}>
          <h2 id="playoff-heading" className={sheetHeadingClass}>The playoff</h2>
          <p className="mt-1 max-w-[70ch] text-sm text-ink-muted">
            Pick each round and your winners move forward. Change an early pick and only the later picks that relied on
            it are cleared.
          </p>
          <BracketPicker
            seeds={sheet.seeds}
            playoff={sheet.playoff}
            picks={draft.bracket}
            onChange={pickInBracket}
            errors={placed.slots}
          />

          <div className="mt-4 border-t border-rule-strong pt-3.5">
            {/* Announced whole ("Your champion Indiana") when the final pick changes. */}
            <div aria-live="polite" aria-atomic="true">
              <p className={fieldLabelClass}>Your champion</p>
              <p className="mt-2 break-words font-display text-[clamp(2rem,7vw,3rem)] leading-none">
                {champion ? <span className="hl-swipe">{champion.name}</span> : <span className="text-ink-muted">Not picked yet</span>}
              </p>
            </div>
            <TextField
              field="tiebreaker"
              label="Tiebreaker"
              className="mt-4 max-w-80"
              value={draft.tiebreaker}
              onChange={v => setField('tiebreaker', v.replace(/\D/g, ''))}
              onBlur={() => leaveField('tiebreaker')}
              error={errorFor('tiebreaker')}
              help="Total points scored by both teams in the championship game."
              inputMode="numeric"
              autoComplete="off"
              maxLength={3}
              placeholder="e.g. 52"
            />
          </div>
        </section>
      </div>

      <EntryProgressBar
        progress={progress}
        saved={saved}
        showSavedNote={!edit}
        submitting={submitting}
        submitLabel={edit ? { idle: 'Save changes', busy: 'Saving…', ready: 'ready to save' } : undefined}
        banner={
          shown && (
            // Focusable so a failed Submit can leave focus on the message that explains it.
            <div key={shown.id} ref={noticeRef} tabIndex={-1} className="outline-none">
              <BarNotice
                message={shown.message}
                action={
                  shown.staleVersion ? (
                    <Button type="button" variant="outline" disabled={reloading} onClick={() => startReload(() => router.refresh())}>
                      {reloading ? 'Reloading…' : 'Reload'}
                    </Button>
                  ) : undefined
                }
              />
            </div>
          )
        }
        onNext={goToNext}
        onSubmit={submit}
      />
    </>
  )
}
