'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { entryState } from '@/lib/bowl/entry-rules'
import type { BowlPoolRow } from '@/lib/bowl/sync'

interface Props {
  bowlPool: BowlPoolRow
  poolStatus: string
}

/** The Settings tab: what the commissioner decides once. Opening, closing and finishing are on the status strip. */
export function BowlSettingsCard({ bowlPool, poolStatus }: Props) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const locked = entryState(bowlPool, poolStatus, new Date()) === 'locked'

  const setAllowEdits = async (value: boolean) => {
    setBusy(true)
    try {
      const res = await fetch('/api/bowl/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bowlPoolId: bowlPool.id, action: 'set_allow_edits', value }),
      })
      const data: { error?: string } = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Could not update settings')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update settings')
    } finally {
      router.refresh()
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-0">
        <CardTitle className="text-base">Rules for this pool</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
          <span>
            Let people change their picks until the lock
            <span className="mt-0.5 block text-sm font-normal text-ink-muted">
              Off: an entry is final once submitted. A game whose teams change can always be re-picked.
            </span>
          </span>
          <Switch checked={bowlPool.allow_edits} disabled={busy || locked} onCheckedChange={v => void setAllowEdits(v)} />
        </label>
        {locked && <p className="text-ink-muted">This can&apos;t change now that picks are locked.</p>}
      </CardContent>
    </Card>
  )
}
