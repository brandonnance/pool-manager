'use client'

import { startTransition, useEffect, useOptimistic, useRef, useState } from 'react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { useShow, type Show } from '@/components/pools/pool-tabs'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import type { Square } from './squares-grid'

interface Props {
  /** The grid as it is now: the page keeps it live */
  squares: Square[]
  /** A Verified mark is saved: the page's own grid takes it */
  onVerified: (ids: string[], verified: boolean) => void
  /** Opens the dialog that gives someone squares; left out when nobody can be added */
  onAdd?: () => void
  show?: Show | null
}

interface Person { name: string; ids: string[]; verified: number }

/** One line for each name on the grid, however it is typed, by name. */
function peopleOn(squares: Square[]): Person[] {
  const people = new Map<string, Person>()
  for (const s of squares) {
    if (!s.participant_name || !s.id) continue
    const key = s.participant_name.toLowerCase()
    const person = people.get(key) ?? { name: s.participant_name, ids: [], verified: 0 }
    person.ids.push(s.id)
    if (s.verified) person.verified++
    people.set(key, person)
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name))
}

const squaresOf = (p: Person) => {
  const all = `${p.ids.length} ${p.ids.length === 1 ? 'square' : 'squares'}`
  return p.verified > 0 && p.verified < p.ids.length ? `${all}, ${p.verified} verified` : all
}

/** Who is on the grid and the commissioner's Verified mark, one box for all of a person's squares. */
export function GridPeopleCard({ squares: live, onVerified, onAdd, show }: Props) {
  // A box changes at once; when the save ends the page's grid takes over again, so a failed save puts it back
  const [squares, mark] = useOptimistic(live, (now, change: { ids: string[]; verified: boolean }) =>
    now.map((s) => (s.id && change.ids.includes(s.id) ? { ...s, verified: change.verified } : s)))
  const saving = useRef(new Set<string>())
  const [search, setSearch] = useState('')
  const [unverifiedOnly, setUnverifiedOnly] = useState(false)
  useShow(show, ({ only, person }) => {
    setSearch(live.find((s) => s.id === person)?.participant_name ?? '')
    setUnverifiedOnly(only === 'unverified')
  })
  // The grid is above this card: without this, a link to these people lands on the grid
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => { if (show) card.current?.scrollIntoView?.({ block: 'start' }) }, [show])

  const people = peopleOn(squares)
  const unverified = people.filter((p) => p.verified < p.ids.length)
  const asked = search.trim().toLowerCase()
  const shown = (unverifiedOnly ? unverified : people).filter((p) => p.name.toLowerCase().includes(asked))

  const setVerified = (person: Person, verified: boolean) => {
    const key = person.name.toLowerCase()
    if (saving.current.has(key)) return
    saving.current.add(key)
    startTransition(async () => {
      mark({ ids: person.ids, verified })
      try {
        const { error } = await createClient().from('sq_squares').update({ verified }).in('id', person.ids)
        if (error) toast.error(`${person.name} was not changed: ${error.message}`)
        else startTransition(() => onVerified(person.ids, verified))
      } catch {
        toast.error(`${person.name} was not changed: could not reach the site.`)
      } finally {
        saving.current.delete(key)
      }
    })
  }

  const filter = (on: boolean, label: string, n: number) => (
    <Button variant={unverifiedOnly === on ? 'secondary' : 'ghost'} aria-pressed={unverifiedOnly === on} onClick={() => setUnverifiedOnly(on)}>
      {label} <span className="tabular-nums text-ink-muted">{n}</span>
    </Button>
  )

  return (
    <Card ref={card} className="scroll-mt-4">
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle className="text-base">People on the grid</CardTitle>
        {onAdd && <Button variant="outline" onClick={onAdd}>Add people</Button>}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {people.length === 0 ? (
          <p className="text-ink-muted">Nobody is on the grid yet. Tap an open square, or press Add people.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Input type="search" aria-label="Search names" placeholder="Search names" value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-40 flex-1" />
              <div className="flex gap-1">
                {filter(false, 'All', people.length)}
                {filter(true, 'Not verified', unverified.length)}
              </div>
            </div>
            <p className="text-ink-muted">Check someone once you have verified them. Only commissioners see this.</p>
            {shown.length === 0 ? (
              <p className="text-ink-muted">{asked ? 'Nobody matches.' : 'Everyone is verified.'}</p>
            ) : (
              <ul className="divide-y divide-rule border-y border-rule">
                {shown.map((p) => {
                  const all = p.verified === p.ids.length
                  return (
                    <li key={p.name.toLowerCase()}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5">
                        <Checkbox
                          aria-label={`${p.name} verified`}
                          checked={all ? true : p.verified > 0 ? 'indeterminate' : false}
                          onCheckedChange={() => setVerified(p, !all)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words font-semibold">{p.name}</span>
                          <span className="block text-ink-muted">{squaresOf(p)}</span>
                        </span>
                        {!all && <span className="shrink-0 text-xs font-semibold text-stamp">Not verified</span>}
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
