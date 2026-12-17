'use client'

import { startTransition, useOptimistic, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, Send } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { confirmationStatus } from '@/lib/bowl/emails'
import { EntrantManageDialog } from './entrant-manage-dialog'
import { LocalTime } from '@/components/local-time'
import { useShow, type Show } from '@/components/pools/pool-tabs'
import type { BowlDashboardData } from '@/lib/data/bowl'

type Entrant = BowlDashboardData['entrants'][number]
type Entry = Entrant['entries'][number]

interface Props {
  bowlPoolId: string
  entryCount: number
  entrants: Entrant[]
  owed: BowlDashboardData['owed']
  /** True once picks can no longer change (the notice route refuses every send): the email buttons go. */
  picksLocked?: boolean
  /** From a "Needs you" line: show only those people */
  show?: Show | null
}

type NoticeMode = 'new' | 'all'
interface NoticeReply { error?: string; sent?: number; failed?: number; remaining?: number; quota?: boolean; last?: string | null }
interface RunResult {
  mode: NoticeMode; sent: number; failed: number; quota: boolean; error: string | null
  /** Whether the run reached anyone at all (a reply named a last person). */
  tried: boolean
}

/** A Verified save gives up after this long: React holds every page change until a pending one ends, so it must end. */
const VERIFY_TIMEOUT_MS = 10_000

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`

/** The one line that says how many emails went out in a run, or why none did. */
function emailedLine(r: RunResult): string {
  if (r.sent === 0 && r.failed === 0 && !r.quota && !r.error) {
    // The card was a moment old: by the time the button was pressed nobody was left to email.
    if (!r.tried) return 'Nobody was emailed: there was no one left to email.'
    // Everyone reached had been emailed already: a reminder skips anyone emailed in the last 10 minutes.
    return r.mode === 'all'
      ? 'Nobody was emailed: everyone who owes was reminded in the last 10 minutes.'
      : 'Nobody was emailed: everyone who owes has already been told.'
  }
  return `Emailed ${people(r.sent)}.`
}

const skippedLine = (n: number) => `${n} skipped: their confirmation email never went out. Fix the email first.`

/**
 * The stored error opens on tap, click and keyboard (a title attribute alone doesn't reach phones).
 * No hover handlers: a phone sends a mouse-enter just before the tap's click, so the tap would
 * open it and then toggle it straight shut.
 */
function NotSent({ error, text = 'Email not sent' }: { error: string | null; text?: string }) {
  const [open, setOpen] = useState(false)
  const label = <span className="font-semibold text-stamp">{text}</span>
  if (!error) return label
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="-mx-2 inline-flex min-h-11 items-center rounded-sm px-2 underline decoration-dotted underline-offset-4 md:min-h-9"
          aria-label={`${text}. Show why`}
        >
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="text-sm" onOpenAutoFocus={e => e.preventDefault()}>
        <p className="break-words">{error}</p>
      </PopoverContent>
    </Popover>
  )
}

/** The confirmation status wording, shared by the table and the phone list. */
function Confirmation({ entrant: e }: { entrant: Entrant }) {
  if (confirmationStatus(e) === 'sent' && e.confirmation_sent_at) {
    return <span>Email sent <LocalTime at={e.confirmation_sent_at} /></span>
  }
  return (
    <>
      <NotSent error={e.confirmation_error} />
      {e.confirmation_sent_at && <p className="text-xs text-ink-muted">Last sent <LocalTime at={e.confirmation_sent_at} /></p>}
    </>
  )
}

/** What a person still owes, and a failed notice while they do. */
function Owes({ entrant: e }: { entrant: Entrant }) {
  if (e.owes === 0) return null
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-xs font-semibold">
      <span>Owes {e.owes}</span>
      {e.repick_notice_error && <NotSent error={e.repick_notice_error} text="Notice not sent" />}
    </p>
  )
}

function ResendButton({ busyId, id, onResend }: { busyId: string | null; id: string; onResend: (id: string) => void }) {
  return (
    <Button variant="outline" disabled={busyId !== null} onClick={() => onResend(id)}>
      {busyId === id ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
      Resend
    </Button>
  )
}

function DisabledTag() {
  return <span className="ml-2 rounded-sm border border-rule px-1.5 py-0.5 text-xs font-semibold text-ink-muted">Disabled</span>
}

/** A person's entries, each with the commissioner's Verified box. Shared by the table and the phone list. */
function Entries({ entrant: e, onVerify }: { entrant: Entrant; onVerify: (person: Entrant, entry: Entry, verified: boolean) => void }) {
  if (e.entries.length === 0) return <p className="text-ink-muted">No entries</p>
  return (
    <div>
      {e.entries.map(en => (
        <label key={en.id} className="flex min-h-11 cursor-pointer items-center gap-2 lg:min-h-8">
          <Checkbox aria-label={`${en.entryName} verified`} checked={en.verified} onCheckedChange={v => onVerify(e, en, v === true)} />
          <span className="min-w-0 break-words">{en.entryName}</span>
          {!en.verified && <span className="shrink-0 text-xs font-semibold text-stamp">Unverified</span>}
        </label>
      ))}
    </div>
  )
}

/** Who has entered, which entries are verified, whether their confirmation email went out, Resend, and Manage for repairs. */
export function BowlEntrantsCard({ bowlPoolId, entryCount, entrants: loaded, owed, picksLocked = false, show }: Props) {
  // A Verified box changes at once, and the list, the count and the filter with it. When the save
  // ends the list loaded from the server takes over again, so a failed save puts the box back.
  const [entrants, markVerified] = useOptimistic(loaded, (people, change: { entryId: string; verified: boolean }) =>
    people.map(p => (p.entries.some(en => en.id === change.entryId)
      ? { ...p, entries: p.entries.map(en => (en.id === change.entryId ? { ...en, verified: change.verified } : en)) }
      : p)))
  const saving = useRef(new Set<string>()) // entry ids with a Verified save on its way
  const router = useRouter()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [unsentOnly, setUnsentOnly] = useState(false)
  const [owesOnly, setOwesOnly] = useState(false)
  const [unverifiedOnly, setUnverifiedOnly] = useState(false)
  const [search, setSearch] = useState('')
  useShow(show, ({ only, person }) => {
    setSearch(loaded.find(e => e.id === person)?.email ?? '')
    setUnverifiedOnly(only === 'unverified')
    setUnsentOnly(only === 'unsent')
    setOwesOnly(only === 'owes')
  })
  const [managingId, setManagingId] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<NoticeMode | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<RunResult | null>(null)
  const running = useRef(false)
  const managing = entrants.find(e => e.id === managingId) ?? null

  const anyOwes = entrants.some(e => e.owes > 0)
  const asked = search.trim().toLowerCase()
  const matches = (e: Entrant) => [e.name, e.email, ...e.entries.map(en => en.entryName)].some(t => t.toLowerCase().includes(asked))
  const shown = entrants.filter(e => matches(e) &&
    (!unsentOnly || confirmationStatus(e) !== 'sent') && (!owesOnly || e.owes > 0) && (!unverifiedOnly || e.entries.some(en => !en.verified)))
  const nobodyLine = asked ? 'Nobody matches.' : [unsentOnly, owesOnly, unverifiedOnly].filter(Boolean).length > 1 ? 'Nobody matches all of these.'
    : owesOnly ? 'Nobody owes a pick.' : unverifiedOnly ? 'Every entry is verified.' : 'Every confirmation email has gone out.'
  const verifiedCount = entrants.reduce((n, e) => n + e.entries.filter(en => en.verified).length, 0)
  const reminderCount = owed.people - owed.skipped
  const totalFor = (mode: NoticeMode) => (mode === 'new' ? owed.notEmailed : reminderCount)
  const dialogCount = confirming ? totalFor(confirming) : 0

  /**
   * Send the notices a batch at a time, each call carrying on after the last person the one before
   * reached. Only emails that went out count as emailed; failures are counted apart.
   */
  const sendNotices = async (mode: NoticeMode) => {
    if (running.current) return
    running.current = true
    const total = totalFor(mode)
    let sent = 0
    let failed = 0
    let quota = false
    let tried = false
    let error: string | null = null
    setResult(null)
    setProgress({ done: 0, total })
    try {
      let after: string | null = null
      for (;;) {
        const res: Response = await fetch('/api/bowl/entrants', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bowlPoolId, action: 'notify_repick', mode, ...(after === null ? {} : { after }) }),
        })
        const data: NoticeReply = await res.json().catch(() => ({}))
        if (!res.ok) { error = data.error ?? 'Could not send the emails'; break }
        const batch = data.sent ?? 0
        sent += batch
        failed += data.failed ?? 0
        quota = data.quota === true
        if (typeof data.last === 'string') tried = true
        setProgress({ done: sent, total })
        if (!((data.remaining ?? 0) > 0 && batch > 0 && !quota) || typeof data.last !== 'string') break
        after = data.last
      }
    } catch (e) {
      error = e instanceof Error ? e.message : 'Could not send the emails'
    } finally {
      running.current = false
      setProgress(null)
      setResult({ mode, sent, failed, quota, error, tried })
      router.refresh()
    }
  }

  const setVerified = (person: Entrant, entry: Entry, verified: boolean) => {
    if (saving.current.has(entry.id)) return
    saving.current.add(entry.id)
    // With the filter on, checking a person's last unverified entry takes their row away: offer a way back.
    const rowLeaves = unverifiedOnly && verified && person.entries.every(en => en.id === entry.id || en.verified)
    startTransition(async () => {
      markVerified({ entryId: entry.id, verified })
      try {
        const res = await fetch('/api/bowl/entrants', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bowlPoolId, action: 'set_verified', entryId: entry.id, verified }),
          signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
        }).catch(() => null)
        if (!res?.ok) {
          const data: { error?: string } = (await res?.json().catch(() => null)) ?? {}
          toast.error(`${entry.entryName} was not changed: ${data.error ?? 'could not reach the site.'}`)
        } else if (rowLeaves) {
          toast.success(`${entry.entryName} verified`, { action: { label: 'Undo', onClick: () => setVerified(person, entry, false) } })
        }
      } finally {
        saving.current.delete(entry.id)
      }
      // Its own transition (one after an await is not part of the outer one): the box holds until the new list is in.
      startTransition(() => router.refresh())
    })
  }

  const resend = async (entrantId: string) => {
    setBusyId(entrantId)
    try {
      const res = await fetch('/api/bowl/entrants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bowlPoolId, action: 'resend', entrantId }),
      })
      const data: { error?: string; emailed?: boolean } = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Could not resend the email')
      if (data.emailed) toast.success('Email sent')
      else toast.error('The email still did not go out. See the reason in the list.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not resend the email')
    } finally {
      router.refresh()
      setBusyId(null)
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-0">
        <CardTitle className="text-base">Entries</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p>
          <span className="font-semibold">{entryCount} {entryCount === 1 ? 'entry' : 'entries'}</span>
          <span className="text-ink-muted"> from {entrants.length} {entrants.length === 1 ? 'person' : 'people'}</span>
        </p>
        {entrants.length > 0 && (
          <div>
            <p className="font-semibold">{verifiedCount} of {entryCount} verified</p>
            <p className="text-ink-muted">Check an entry once you have verified it. Only commissioners see this.</p>
          </div>
        )}

        {owed.people > 0 && (
          <div className="space-y-2">
            <p className="font-semibold">
              {owed.people} {owed.people === 1 ? 'person owes' : 'people owe'} a pick ({owed.entries} {owed.entries === 1 ? 'entry' : 'entries'}).
            </p>
            {/* After the lock nobody can make a pick, so there is nobody to email. */}
            {!picksLocked && (
              <>
                {owed.skipped > 0 && <p className="text-ink-muted">{skippedLine(owed.skipped)}</p>}
                <div className="flex flex-wrap gap-2">
                  {owed.notEmailed > 0 && (
                    <Button disabled={progress !== null} onClick={() => setConfirming('new')}>Email them ({owed.notEmailed})</Button>
                  )}
                  {reminderCount > 0 && (
                    <Button variant="outline" disabled={progress !== null} onClick={() => setConfirming('all')}>
                      Remind everyone who still owes ({reminderCount})
                    </Button>
                  )}
                </div>
              </>
            )}
            {progress && (
              <p role="status" className="flex items-center gap-2 text-ink-muted">
                <Loader2 className="size-4 animate-spin" />Emailed {progress.done} of {progress.total}…
              </p>
            )}
            {result && (
              <div role="status" className="space-y-1">
                {result.error && <p className="text-stamp">{result.error}</p>}
                {(result.sent > 0 || !result.error) && <p>{emailedLine(result)}</p>}
                {result.failed > 0 && <p>{result.failed} could not be sent. See “Notice not sent” on their rows.</p>}
                {result.quota && (
                  <p>
                    The email service&apos;s sending limit is used up, so the rest did not go. Try again tomorrow. If it is
                    refused again, the monthly limit is used up.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {entrants.length === 0 ? (
          <p className="text-ink-muted">No entries yet.</p>
        ) : (
          <>
            <Input type="search" aria-label="Search names" placeholder="Search names" value={search} onChange={e => setSearch(e.target.value)} />
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
              <span>Not verified only</span>
              <Switch checked={unverifiedOnly} onCheckedChange={setUnverifiedOnly} />
            </label>
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
              <span>Email not sent only</span>
              <Switch checked={unsentOnly} onCheckedChange={setUnsentOnly} />
            </label>
            {(anyOwes || owesOnly) && (
              <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
                <span>Owes a pick</span>
                <Switch checked={owesOnly} onCheckedChange={setOwesOnly} />
              </label>
            )}
            {shown.length === 0 ? (
              <p className="text-ink-muted">{nobodyLine}</p>
            ) : (
              <>
                {/* A table from lg up, stacked rows below: at tablet widths the five columns would push Manage out of sight. */}
                <div className="hidden lg:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead>Entries</TableHead>
                        <TableHead>Confirmation</TableHead>
                        <TableHead><span className="sr-only">Actions</span></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shown.map(e => (
                        <TableRow key={e.id}>
                          {/* Name, email and status wrap (the shared cell is no-wrap) so the buttons stay in the card. */}
                          <TableCell className="whitespace-normal break-words">
                            <p className="font-semibold">{e.name}{!e.active && <DisabledTag />}</p>
                            <Owes entrant={e} />
                          </TableCell>
                          <TableCell className="whitespace-normal break-all">{e.email}</TableCell>
                          <TableCell className="whitespace-normal"><Entries entrant={e} onVerify={setVerified} /></TableCell>
                          <TableCell className="whitespace-normal"><Confirmation entrant={e} /></TableCell>
                          <TableCell>
                            {/* A flex row, not inline buttons: a button that starts with an icon sits on a different text baseline. */}
                            <div className="flex items-center justify-end gap-2">
                              <ResendButton busyId={busyId} id={e.id} onResend={resend} />
                              <Button variant="outline" onClick={() => setManagingId(e.id)}>Manage</Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <ul className="divide-y divide-rule border-y border-rule lg:hidden">
                  {shown.map(e => (
                    <li key={e.id} className="space-y-1 py-3">
                      <p className="font-semibold">{e.name}{!e.active && <DisabledTag />}</p>
                      <Entries entrant={e} onVerify={setVerified} />
                      <p className="break-all">{e.email}</p>
                      <Owes entrant={e} />
                      <div><Confirmation entrant={e} /></div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <ResendButton busyId={busyId} id={e.id} onResend={resend} />
                        <Button variant="outline" onClick={() => setManagingId(e.id)}>Manage</Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}

        <AlertDialog open={confirming !== null} onOpenChange={open => { if (!open) setConfirming(null) }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{confirming === 'all' ? 'Remind everyone who still owes?' : 'Email the people who owe a pick?'}</AlertDialogTitle>
              <AlertDialogDescription>
                {dialogCount === 1 ? 'Sends one email to 1 person' : `Sends one email to each of ${dialogCount} people`} with their
                private link. The email service allows about 100 a day across all pools.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <Button onClick={() => { const mode = confirming; setConfirming(null); if (mode) void sendNotices(mode) }}>Send emails</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {managing && (
          <EntrantManageDialog key={managing.id} bowlPoolId={bowlPoolId} entrant={managing} onClose={() => setManagingId(null)} />
        )}
      </CardContent>
    </Card>
  )
}
