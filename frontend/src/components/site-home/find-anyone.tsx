'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Input } from '@/components/ui/input'
import { LocalTime } from '@/components/local-time'
import { MIN_LETTERS, type Found, type FoundPerson, type Place } from '@/lib/pools/find-people'

/** Wait this long after the last letter before asking. */
const PAUSE_MS = 250

/** What is known about their private link there. Nothing for a pool without one. */
function LinkLine({ place: { problem, openedAt, emailedAt } }: { place: Place }) {
  return (
    <>
      {problem && <span className="block font-semibold text-stamp">{problem}</span>}
      {openedAt
        ? <span className="block">Link last opened <LocalTime at={openedAt} />.</span>
        : emailedAt && !problem && <span className="block">Link emailed <LocalTime at={emailedAt} />, not opened yet.</span>}
    </>
  )
}

function Person({ person }: { person: FoundPerson }) {
  return (
    <li className="py-3">
      <p className="break-words font-semibold">{person.name}</p>
      {person.otherNames.length > 0 && <p className="break-words text-ink-muted">Also: {person.otherNames.join(', ')}</p>}
      <p className="break-all text-ink-muted">{person.nameOnly ? 'Name only, no email' : person.email}</p>
      <ul className="mt-1">
        {person.places.map((p) => (
          <li key={p.key} className="border-t border-rule py-1.5 text-ink-muted first:border-t-0">
            <Link href={p.href} className="inline-flex min-h-11 items-center break-words font-medium text-ink underline decoration-rule-strong underline-offset-4 hover:decoration-ink md:min-h-0">{p.title}</Link>
            <span className="block break-words">{p.archived && 'Archived. '}{p.detail}</span>
            <LinkLine place={p} />
          </li>
        ))}
      </ul>
    </li>
  )
}

const NOTHING: Found = { people: [], more: 0 }

function saying({ people, more }: Found): string {
  if (people.length === 0) return 'Nobody matches.'
  if (more > 0) return `Showing ${people.length} of ${people.length + more}. Type more to narrow it down.`
  return people.length === 1 ? '1 person' : `${people.length} people`
}

/** One box for every player, name on a grid and account on the site. The super admin's page only. */
export function FindAnyone() {
  const [typed, setTyped] = useState('')
  const [found, setFound] = useState<Found>(NOTHING)
  const [status, setStatus] = useState('')
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined)
  const asking = useRef<AbortController | null>(null)

  const stop = () => {
    clearTimeout(pause.current)
    asking.current?.abort()
  }
  useEffect(() => stop, [])

  const ask = async (q: string) => {
    const mine = new AbortController()
    asking.current = mine
    let next = NOTHING
    let says: string
    setStatus('Searching…')
    try {
      const res = await fetch('/api/admin/people', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q }), signal: mine.signal,
      })
      const body = await res.json().catch(() => null)
      if (res.ok && body) {
        next = body as Found
        says = saying(next)
      } else says = body?.error ?? 'The search did not work just now. Try again.'
    } catch {
      says = 'Could not reach the site. Try again.'
    }
    if (mine.signal.aborted) return // a newer search has taken over
    setFound(next)
    setStatus(says)
  }

  const change = (value: string) => {
    stop()
    setTyped(value)
    const q = value.trim()
    if (q.length < MIN_LETTERS) {
      setFound(NOTHING)
      setStatus('')
    } else pause.current = setTimeout(() => void ask(q), PAUSE_MS)
  }

  return (
    <div className="space-y-3">
      <Input
        type="search" aria-label="Find anyone by name or email" placeholder="Name or email" autoComplete="off" maxLength={100}
        value={typed} onChange={(e) => change(e.target.value)}
      />
      <p role="status" className="text-ink-muted empty:hidden">{status}</p>
      {found.people.length > 0 && (
        <ul aria-label="People found" className="divide-y divide-rule border-y border-rule">
          {found.people.map((p) => <Person key={p.key} person={p} />)}
        </ul>
      )}
    </div>
  )
}
