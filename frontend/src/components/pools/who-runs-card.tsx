'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import type { PoolPeople } from '@/lib/pools/pool-people'
import { LocalTime } from '@/components/local-time'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface Props {
  poolId: string
  orgId: string
  viewerId: string
  /** null when the list could not be read */
  people: PoolPeople | null
}

/** A change that asks first */
interface Asking { title: string; text: string; button: string; run: () => Promise<boolean> }

const INVITE_DAYS = 7
const NOTHING_CHANGED = 'Nothing was changed. Reload this page and try again.'

type Reply = { data: unknown[] | null; error: { message: string } | null }

/** Commissioners and organization admins, on the Settings tab of a pool whose players have no accounts. */
export function WhoRunsCard({ poolId, orgId, viewerId, people }: Props) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [adding, setAdding] = useState(false)

  /** A change the database's own rules refuse comes back as no rows and no error, so no row means no change. */
  const save = async (write: PromiseLike<Reply>, done: string): Promise<boolean> => {
    setBusy(true)
    try {
      const { data, error } = await write
      if (error || !data?.length) {
        toast.error(error?.message ?? NOTHING_CHANGED)
        return false
      }
      toast.success(done)
      router.refresh()
      return true
    } catch {
      toast.error('Could not reach the site. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }

  const memberships = () => createClient().from('pool_memberships')
  const commissioner = () => ({ role: 'commissioner', status: 'approved', approved_by: viewerId, approved_at: new Date().toISOString() })
  const promote = (membershipId: string, name: string) =>
    save(memberships().update(commissioner()).eq('id', membershipId).select('id'), `${name} is now a commissioner`)

  const askRemove = (p: PoolPeople['run'][number]) => setAsking({
    title: `Remove ${p.name}?`,
    text: `${p.name} can no longer manage this pool. If they are playing in it, their entry stays.`,
    button: 'Remove',
    run: () => save(memberships().delete().eq('id', p.membershipId!).select('id'), `${p.name} no longer runs this pool`),
  })
  const askPromote = (p: PoolPeople['asked'][number]) => setAsking({
    title: `Make ${p.name} a commissioner?`,
    text: `${p.name} can then change everything in this pool: its entries, games and settings.`,
    button: 'Make commissioner',
    run: () => promote(p.membershipId, p.name),
  })
  const askDecline = (p: PoolPeople['asked'][number]) => setAsking({
    title: `Decline ${p.name}?`,
    text: 'They do not get to manage this pool. They can ask again with a new invite.',
    button: 'Decline',
    run: () => save(memberships().delete().eq('id', p.membershipId).select('id'), `${p.name} was declined`),
  })

  const add = async (p: PoolPeople['canAdd'][number]) => {
    const saved = p.membershipId
      ? await promote(p.membershipId, p.name)
      : await save(memberships().insert({ pool_id: poolId, user_id: p.userId, ...commissioner() }).select('id'), `${p.name} is now a commissioner`)
    if (saved) setAdding(false)
  }

  const invite = () => save(
    createClient().from('join_links').insert({
      pool_id: poolId, created_by: viewerId, max_uses: 1,
      token: crypto.randomUUID().replaceAll('-', ''),
      expires_at: new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString(),
    }).select('id'),
    'The invite link is ready to copy',
  )
  const turnOff = (id: string) => save(createClient().from('join_links').delete().eq('id', id).select('id'), 'That invite link is off')
  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/join/${token}`)
      toast.success('Link copied')
    } catch {
      toast.error('The link could not be copied')
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Who runs this pool</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        {people === null ? (
          <p className="text-ink-muted">This list could not be read just now. Reload this page.</p>
        ) : (
          <>
            <ul className="divide-y divide-rule border-y border-rule">
              {people.run.map((p) => (
                <li key={p.userId} className="flex min-h-11 items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 font-semibold"><span className="min-w-0 break-words">{p.name}</span>{p.you && <Badge variant="secondary">You</Badge>}</span>
                    <span className="block text-ink-muted">{p.orgAdmin ? 'Organization admin' : 'Commissioner'}</span>
                  </span>
                  {p.canRemove && <Button variant="outline" disabled={busy} aria-label={`Remove ${p.name}`} onClick={() => askRemove(p)}>Remove</Button>}
                </li>
              ))}
            </ul>

            {people.asked.length > 0 && (
              <div>
                <h3 className="font-semibold">Asked to help run this pool</h3>
                <ul className="mt-2 divide-y divide-rule border-y border-rule">
                  {people.asked.map((p) => (
                    <li key={p.membershipId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2">
                      <span className="min-w-0 break-words font-semibold">{p.name}</span>
                      <span className="flex flex-wrap gap-2">
                        <Button disabled={busy} aria-label={`Make ${p.name} a commissioner`} onClick={() => askPromote(p)}>Make commissioner</Button>
                        <Button variant="outline" disabled={busy} aria-label={`Decline ${p.name}`} onClick={() => askDecline(p)}>Decline</Button>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {people.canChange ? (
              <>
                <Button variant="outline" onClick={() => setAdding(true)}>Add a commissioner</Button>
                <p className="text-ink-muted">
                  Organization admins run every pool in the organization. Change them on the{' '}
                  <Link href={`/orgs/${orgId}/members`} className="font-semibold text-ledger underline underline-offset-2">organization&apos;s members page</Link>.
                </p>
              </>
            ) : (
              <p className="text-ink-muted">Only an organization admin can add or remove commissioners.</p>
            )}

            <Dialog open={adding} onOpenChange={setAdding}>
              <DialogContent className="max-h-[85dvh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Add a commissioner</DialogTitle>
                  <DialogDescription>A commissioner can change everything in this pool: its entries, games and settings.</DialogDescription>
                </DialogHeader>
                {people.canAdd.length === 0 ? (
                  <p className="text-sm">Nobody else is in this organization yet.</p>
                ) : (
                  <ul className="divide-y divide-rule border-y border-rule text-sm">
                    {people.canAdd.map((p) => (
                      <li key={p.userId} className="flex items-center justify-between gap-3 py-2">
                        <span className="min-w-0 break-words font-semibold">{p.name}</span>
                        <Button variant="outline" disabled={busy} aria-label={`Add ${p.name}`} onClick={() => add(p)}>Add</Button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="space-y-3 text-sm">
                  <div>
                    <h3 className="font-semibold">Someone who isn&apos;t listed?</h3>
                    <p className="text-ink-muted">Send them an invite link. They sign in or make an account, then their name shows here for you to approve. It is not for players.</p>
                  </div>
                  {people.invites.length === 0 ? (
                    <Button variant="outline" disabled={busy} onClick={invite}>Make an invite link</Button>
                  ) : people.invites.map((i) => (
                    <div key={i.id} className="space-y-2">
                      <p className="text-ink-muted">
                        An invite is ready. {i.expiresAt ? <>It works until <LocalTime at={i.expiresAt} as="date" />.</> : 'It has no end date.'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button onClick={() => copy(i.token)}>Copy link</Button>
                        <Button variant="outline" disabled={busy} onClick={() => turnOff(i.id)}>Turn it off</Button>
                      </div>
                    </div>
                  ))}
                </div>
              </DialogContent>
            </Dialog>
          </>
        )}
      </CardContent>

      <AlertDialog open={asking !== null} onOpenChange={(open) => { if (!open) setAsking(null) }}>
        {asking && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{asking.title}</AlertDialogTitle>
              <AlertDialogDescription>{asking.text}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => { void asking.run() }}>{asking.button}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </Card>
  )
}
