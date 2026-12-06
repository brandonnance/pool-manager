'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, Send } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { confirmationStatus } from '@/lib/bowl/emails'
import { EntrantManageDialog } from './entrant-manage-dialog'
import { POOL_TIMEZONE } from '@/lib/desperation/schedule'
import type { BowlDashboardData } from '@/lib/data/bowl'

type Entrant = BowlDashboardData['entrants'][number]

interface Props {
  bowlPoolId: string
  entryCount: number
  entrants: Entrant[]
}

/** "Sat, Dec 12, 11:00 AM CT" */
function fmtCT(iso: string): string {
  const d = new Date(iso)
  const day = d.toLocaleDateString('en-US', { timeZone: POOL_TIMEZONE, weekday: 'short', month: 'short', day: 'numeric' })
  const time = d.toLocaleTimeString('en-US', { timeZone: POOL_TIMEZONE, hour: 'numeric', minute: '2-digit' })
  return `${day}, ${time} CT`
}

/**
 * The stored error opens on tap, click and keyboard (a title attribute alone doesn't reach phones).
 * No hover handlers: a phone sends a mouse-enter just before the tap's click, so the tap would
 * open it and then toggle it straight shut.
 */
function NotSent({ error }: { error: string | null }) {
  const [open, setOpen] = useState(false)
  const label = <span className="font-semibold text-stamp">Email not sent</span>
  if (!error) return label
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="-mx-2 inline-flex min-h-11 items-center rounded-sm px-2 underline decoration-dotted underline-offset-4 md:min-h-9"
          aria-label="Email not sent. Show why"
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
    return <span className="whitespace-nowrap">Email sent {fmtCT(e.confirmation_sent_at)}</span>
  }
  return (
    <>
      <NotSent error={e.confirmation_error} />
      {e.confirmation_sent_at && <p className="text-xs text-ink-muted">Last sent {fmtCT(e.confirmation_sent_at)}</p>}
    </>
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

/** Who has entered, whether their confirmation email went out, Resend, and Manage for repairs. */
export function BowlEntrantsCard({ bowlPoolId, entryCount, entrants }: Props) {
  const router = useRouter()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [unsentOnly, setUnsentOnly] = useState(false)
  const [managingId, setManagingId] = useState<string | null>(null)
  const managing = entrants.find(e => e.id === managingId) ?? null

  const shown = unsentOnly ? entrants.filter(e => confirmationStatus(e) !== 'sent') : entrants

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

        {entrants.length === 0 ? (
          <p className="text-ink-muted">No entries yet.</p>
        ) : (
          <>
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
              <span>Email not sent only</span>
              <Switch checked={unsentOnly} onCheckedChange={setUnsentOnly} />
            </label>
            {shown.length === 0 ? (
              <p className="text-ink-muted">Every confirmation email has gone out.</p>
            ) : (
              <>
                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead className="text-right">Entries</TableHead>
                        <TableHead>Confirmation</TableHead>
                        <TableHead><span className="sr-only">Actions</span></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shown.map(e => (
                        <TableRow key={e.id}>
                          <TableCell className="font-semibold">{e.name}{!e.active && <DisabledTag />}</TableCell>
                          <TableCell>{e.email}</TableCell>
                          <TableCell className="text-right">{e.entryCount}</TableCell>
                          <TableCell><Confirmation entrant={e} /></TableCell>
                          <TableCell className="space-x-2 text-right whitespace-nowrap">
                            <ResendButton busyId={busyId} id={e.id} onResend={resend} />
                            <Button variant="outline" onClick={() => setManagingId(e.id)}>Manage</Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <ul className="divide-y divide-rule border-y border-rule md:hidden">
                  {shown.map(e => (
                    <li key={e.id} className="space-y-1 py-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="min-w-0 font-semibold">{e.name}{!e.active && <DisabledTag />}</p>
                        <p className="shrink-0 text-ink-muted">{e.entryCount} {e.entryCount === 1 ? 'entry' : 'entries'}</p>
                      </div>
                      <p className="break-all">{e.email}</p>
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

        {managing && (
          <EntrantManageDialog key={managing.id} bowlPoolId={bowlPoolId} entrant={managing} onClose={() => setManagingId(null)} />
        )}
      </CardContent>
    </Card>
  )
}
