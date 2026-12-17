'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import type { PoolMove } from '@/lib/data/move-pool'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { listOf } from '@/components/site-home/list-of'

const NO_REPLY = 'Could not reach the site. Try again.'

/** Moves a pool to another organization, for the super admin. It says who starts and stops running it first. */
export function MovePoolButton({ poolId, poolName }: { poolId: string; poolName: string }) {
  const router = useRouter()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [move, setMove] = useState<PoolMove | null>(null)
  const [toOrgId, setToOrgId] = useState('')
  /** Who was unticked: they stop running it */
  const [dropped, setDropped] = useState<string[]>([])
  const [moving, setMoving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const target = move?.targets.find((t) => t.id === toOrgId)

  const pick = (orgId: string) => { setToOrgId(orgId); setDropped([]); setError(null) }

  const look = async () => {
    setOpen(true)
    setMove(null)
    pick('')
    try {
      const res = await fetch(`/api/admin/move-pool?poolId=${poolId}`, { cache: 'no-store' })
      const body = await res.json()
      if (res.ok) setMove(body)
      else setError(body.error ?? NO_REPLY)
    } catch {
      setError(NO_REPLY)
    }
  }

  const go = async () => {
    if (!move || !target || moving) return
    setMoving(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/move-pool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          poolId, fromOrgId: move.from.id, toOrgId,
          keep: target.stops.map((s) => s.userId).filter((userId) => !dropped.includes(userId)),
        }),
      })
      const body = await res.json()
      if (!res.ok) return setError(body.error ?? NO_REPLY)
      toast.success(`${poolName} is in ${target.name} now`)
      setOpen(false)
      router.refresh()
    } catch {
      setError(NO_REPLY)
    } finally {
      setMoving(false)
    }
  }

  return (
    <>
      <Button variant="outline" aria-label={`Move ${poolName} to another organization`} onClick={look}>Move</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Move {poolName}</DialogTitle>
            <DialogDescription>
              {move && <>It is in {move.from.name} now. </>}Entries, picks, scores and every link stay as they are. What can change is who runs it.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-sm">
            {!move && !error && <p className="text-ink-muted">Reading the organizations...</p>}
            {move?.targets.length === 0 && <p>There is no other organization to move it to.</p>}
            {move && move.targets.length > 0 && (
              <div className="space-y-2">
                <Label htmlFor={id}>Move it to</Label>
                <Select value={toOrgId} onValueChange={pick}>
                  <SelectTrigger id={id} className="w-full"><SelectValue placeholder="Pick an organization" /></SelectTrigger>
                  <SelectContent>
                    {move.targets.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}

            {target && (
              <div className="space-y-2" aria-live="polite">
                {target.starts.length === 0 && target.stops.length === 0 && <p>The same people run it.</p>}
                {target.starts.length > 0 && (
                  <p>{listOf(target.starts)} will run this pool too, as {target.starts.length === 1 ? 'an admin' : 'admins'} of {target.name}.</p>
                )}
                {target.stops.length > 0 && (
                  <>
                    <p>{listOf(target.stops.map((s) => s.name))} can run it today only as {target.stops.length === 1 ? 'an admin' : 'admins'} of {move!.from.name}.</p>
                    <ul>
                      {target.stops.map((s) => {
                        const kept = !dropped.includes(s.userId)
                        return (
                          <li key={s.userId}>
                            <Label htmlFor={`${id}-${s.userId}`} className="flex min-h-11 items-center gap-3 font-normal">
                              <Checkbox
                                id={`${id}-${s.userId}`}
                                checked={kept}
                                onCheckedChange={() => setDropped(kept ? [...dropped, s.userId] : dropped.filter((userId) => userId !== s.userId))}
                              />
                              Keep {s.name} as a commissioner
                            </Label>
                            {!kept && <p className="text-ink-muted">{s.name} will no longer run this pool.</p>}
                          </li>
                        )
                      })}
                    </ul>
                  </>
                )}
              </div>
            )}
            {error && <p role="alert" className="text-stamp">{error}</p>}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!target || moving} onClick={go}>{moving ? 'Moving...' : 'Move it'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
