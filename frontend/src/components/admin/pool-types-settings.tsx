'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import type { PoolTypes } from '@/lib/site-settings'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'

const POOL_TYPES: Array<{ key: keyof PoolTypes; name: string; about: string }> = [
  { key: 'squares', name: 'Squares', about: 'A 10 by 10 grid for one game, the playoffs or March Madness' },
  { key: 'bowl_buster', name: 'Bowl Buster', about: 'Pick the winner of every bowl and the playoff bracket' },
  { key: 'nfl_desperation', name: 'NFL Desperation', about: 'Weekly all-or-nothing NFL picks' },
  { key: 'march_madness', name: 'March Madness Blind Draw', about: '64 people, each drawn a team at random' },
  { key: 'golf', name: 'Golf', about: 'Pick golfers by tier for a tournament' },
]

/** Which pool types can be created. A type that is off keeps the pools it already has. */
export function PoolTypesSettings({ initialPoolTypes }: { initialPoolTypes: PoolTypes }) {
  const router = useRouter()
  const [saved, setSaved] = useState(initialPoolTypes)
  const [poolTypes, setPoolTypes] = useState(initialPoolTypes)
  const [isSaving, setIsSaving] = useState(false)
  const hasChanges = POOL_TYPES.some(({ key }) => poolTypes[key] !== saved[key])

  const handleSave = async () => {
    setIsSaving(true)
    const { data, error } = await createClient()
      .from('site_settings')
      .update({ value: { ...poolTypes } })
      .eq('key', 'enabled_pool_types')
      .select('key')
    setIsSaving(false)

    // The database answers a write it did not allow with no rows and no error
    if (error || !data?.length) {
      toast.error('That was not saved. Reload the page and try again.')
      return
    }
    setSaved(poolTypes)
    toast.success('Saved')
    router.refresh()
  }

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-rule">
        {POOL_TYPES.map(({ key, name, about }) => (
          <li key={key} className="flex min-h-11 items-center justify-between gap-4 py-3">
            <div className="min-w-0 space-y-0.5">
              <Label htmlFor={key} className="text-base font-medium">{name}</Label>
              <p className="text-sm text-muted-foreground">{about}</p>
            </div>
            <Switch
              id={key}
              className="relative after:absolute after:-inset-x-2 after:-inset-y-3.5"
              checked={poolTypes[key]}
              disabled={isSaving}
              onCheckedChange={(on) => setPoolTypes((prev) => ({ ...prev, [key]: on }))}
            />
          </li>
        ))}
      </ul>

      {hasChanges && (
        <div className="flex justify-end border-t border-rule pt-4">
          <Button onClick={handleSave} disabled={isSaving} className="min-h-11 w-full sm:w-auto">
            {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save changes
          </Button>
        </div>
      )}
    </div>
  )
}
