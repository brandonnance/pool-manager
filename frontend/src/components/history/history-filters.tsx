'use client'

import { useRouter } from 'next/navigation'
import { historyHref } from './history-href'

interface Choice { id: string; name: string }

function Pick({ label, every, choices, value, onPick }: { label: string; every: string; choices: Choice[]; value?: string; onPick: (id: string) => void }) {
  return (
    <label className="block min-w-0 flex-1 text-sm font-semibold">
      {label}
      <select
        value={value ?? ''}
        onChange={(e) => onPick(e.target.value)}
        className="mt-1 block h-11 w-full rounded-md border border-input bg-background px-3 text-base font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10 md:text-sm"
      >
        <option value="">{every}</option>
        {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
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
