'use client'

import { useId } from 'react'
import { useRouter } from 'next/navigation'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { historyHref } from './history-href'

interface Choice { id: string; name: string }

/** The list needs a value for every choice, "every pool" included */
const ALL = 'all'

function Pick({ label, every, choices, value, onPick }: { label: string; every: string; choices: Choice[]; value?: string; onPick: (id: string) => void }) {
  const id = useId()
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value || ALL} onValueChange={(v) => onPick(v === ALL ? '' : v)}>
        <SelectTrigger id={id} className="w-full min-w-0"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{every}</SelectItem>
          {choices.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}

/** One pool, one person, or both. A new choice starts from the newest change. */
export function HistoryFilters({ pools, people, poolId, personId }: { pools: Choice[]; people: Choice[]; poolId?: string; personId?: string }) {
  const router = useRouter()
  return (
    <div className="flex flex-col gap-3 sm:max-w-xl sm:flex-row">
      <Pick label="Pool" every="Every pool" choices={pools} value={poolId} onPick={(id) => router.push(historyHref({ poolId: id, personId }))} />
      <Pick label="Who" every="Everyone" choices={people} value={personId} onPick={(id) => router.push(historyHref({ poolId, personId: id }))} />
    </div>
  )
}
