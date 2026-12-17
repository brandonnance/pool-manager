'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'

interface Props {
  ndPoolId: string
  selfJoinEnabled: boolean
  allowMidseasonJoin: boolean
}

type Patch = { self_join_enabled?: boolean; allow_midseason_join?: boolean }

/**
 * Who the public join link lets in. The status strip at the top of the page turns the first switch
 * too (Close entries), so both follow the saved settings whenever the page is read again.
 */
export function NdJoinSettings({ ndPoolId, selfJoinEnabled, allowMidseasonJoin }: Props) {
  const router = useRouter()
  const [selfJoin, setSelfJoin] = useState(selfJoinEnabled)
  const [midseason, setMidseason] = useState(allowMidseasonJoin)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState({ selfJoinEnabled, allowMidseasonJoin })
  if (saved.selfJoinEnabled !== selfJoinEnabled || saved.allowMidseasonJoin !== allowMidseasonJoin) {
    setSaved({ selfJoinEnabled, allowMidseasonJoin })
    setSelfJoin(selfJoinEnabled)
    setMidseason(allowMidseasonJoin)
  }

  const save = async (patch: Patch) => {
    const prev = { selfJoin, midseason }
    if (patch.self_join_enabled !== undefined) setSelfJoin(patch.self_join_enabled)
    if (patch.allow_midseason_join !== undefined) setMidseason(patch.allow_midseason_join)
    setSaving(true)
    try {
      const res = await fetch('/api/desperation/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ndPoolId, ...patch }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Could not save')
      router.refresh()
    } catch (e) {
      setSelfJoin(prev.selfJoin)
      setMidseason(prev.midseason)
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3 border-t pt-3">
      <Row
        id="nd-self-join"
        label="Anyone with the link can join"
        hint="Off means only players you add yourself get in. Lost-link re-sends keep working."
        checked={selfJoin}
        disabled={saving}
        onChange={(v) => save({ self_join_enabled: v })}
      />
      <Row
        id="nd-midseason"
        label="Keep joining open after Week 1"
        hint="Late joiners start with the next unplayed week and get no points for earlier weeks."
        checked={midseason}
        disabled={saving || !selfJoin}
        onChange={(v) => save({ allow_midseason_join: v })}
      />
    </div>
  )
}

function Row({ id, label, hint, checked, disabled, onChange }: {
  id: string
  label: string
  hint: string
  checked: boolean
  disabled: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm">{label}</Label>
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} className="mt-0.5 shrink-0" />
    </div>
  )
}
