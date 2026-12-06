'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { BowlDashboardData } from '@/lib/data/bowl'

type Entrant = BowlDashboardData['entrants'][number]

interface Props {
  bowlPoolId: string
  entrant: Entrant
  onClose: () => void
}

/** Fix a person's name or email, remove one of their entries, or turn their private link off or on. */
export function EntrantManageDialog({ bowlPoolId, entrant, onClose }: Props) {
  const router = useRouter()
  const [name, setName] = useState(entrant.name)
  const [email, setEmail] = useState(entrant.email)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // What the last Save did, kept in the dialog: a failed email must not go by as a toast.
  const [saved, setSaved] = useState<{ text: string; emailFailed: boolean } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)

  /** Posts one action. Returns the reply on success; on failure shows the error in the dialog. */
  const post = async (key: string, body: Record<string, unknown>, fallback: string): Promise<Record<string, unknown> | null> => {
    if (busy) return null
    setBusy(key)
    setError(null)
    setSaved(null)
    try {
      const res = await fetch('/api/bowl/entrants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bowlPoolId, ...body }),
      })
      const data: Record<string, unknown> = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(typeof data.error === 'string' ? data.error : fallback)
        return null
      }
      router.refresh()
      return data
    } catch {
      setError(fallback)
      return null
    } finally {
      setBusy(null)
    }
  }

  const dirty = name !== entrant.name || email !== entrant.email

  const save = async () => {
    const body: Record<string, unknown> = { action: 'update_entrant', entrantId: entrant.id }
    if (name !== entrant.name) body.name = name
    if (email !== entrant.email) body.email = email
    const data = await post('save', body, 'Could not save the changes')
    if (!data) return
    if (data.emailed === true) setSaved({ text: 'Saved. The new private link was emailed.', emailFailed: false })
    else if (data.emailed === false) setSaved({ text: 'Saved, but the email did not go out. Use Resend.', emailFailed: true })
    else setSaved({ text: 'Saved', emailFailed: false })
  }

  const removeEntry = async (entryId: string) => {
    const data = await post(`remove:${entryId}`, { action: 'remove_entry', entryId }, 'Could not remove the entry')
    if (!data) return
    setRemoving(null)
    if (data.removedPerson === true) onClose()
  }

  const setActive = async (active: boolean) => {
    await post('active', { action: 'set_active', entrantId: entrant.id, active }, 'Could not update the link')
  }

  const only = entrant.entries.length === 1
  const spinner = (key: string) => (busy === key ? <Loader2 className="size-4 animate-spin" /> : null)

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{entrant.name}</DialogTitle>
          <DialogDescription>Fix this person&apos;s details, remove an entry, or turn their link off.</DialogDescription>
        </DialogHeader>

        <section className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={`entrant-name-${entrant.id}`}>Name</Label>
            <Input id={`entrant-name-${entrant.id}`} value={name} maxLength={200} onChange={e => setName(e.target.value)} disabled={busy !== null} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`entrant-email-${entrant.id}`}>Email</Label>
            <Input id={`entrant-email-${entrant.id}`} type="email" value={email} maxLength={254} onChange={e => setEmail(e.target.value)} disabled={busy !== null} />
            <p className="text-sm text-ink-muted">Changing the email makes a new private link and sends it to the new address. The old link stops working.</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button disabled={busy !== null || !dirty} onClick={() => void save()}>
              {spinner('save')}
              Save
            </Button>
            {/* Always in the page, so the result is announced when it appears. */}
            <p role="status" className={cn('text-sm', saved?.emailFailed && 'font-semibold text-stamp')}>{saved?.text}</p>
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Entries</h3>
          <ul className="divide-y divide-rule border-y border-rule">
            {entrant.entries.map(en => (
              <li key={en.id} className="space-y-2 py-2">
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 break-words text-sm">{en.entryName}</p>
                  {removing !== en.id && (
                    <Button variant="outline" disabled={busy !== null} onClick={() => setRemoving(en.id)}>Remove</Button>
                  )}
                </div>
                {removing === en.id && (
                  <div className="space-y-2 text-sm">
                    <p>Remove “{en.entryName}”? Its picks are deleted. This can&apos;t be undone.</p>
                    {only && <p>It is {entrant.name}&apos;s only entry, so {entrant.name} leaves the pool too.</p>}
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button variant="destructive" disabled={busy !== null} onClick={() => void removeEntry(en.id)}>
                        {spinner(`remove:${en.id}`)}
                        Remove entry
                      </Button>
                      <Button variant="outline" disabled={busy !== null} onClick={() => setRemoving(null)}>Keep</Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-2">
          <p id={`entrant-active-help-${entrant.id}`} className="text-sm text-ink-muted">
            Disabled: the private link stops working and this email can&apos;t add entries. The entries stay in the pool.
          </p>
          <Button
            variant="outline"
            disabled={busy !== null}
            aria-describedby={`entrant-active-help-${entrant.id}`}
            onClick={() => void setActive(!entrant.active)}
          >
            {spinner('active')}
            {entrant.active ? 'Disable link' : 'Enable link'}
          </Button>
        </section>

        {error && <p role="alert" className="text-sm font-semibold text-stamp">{error}</p>}
      </DialogContent>
    </Dialog>
  )
}
