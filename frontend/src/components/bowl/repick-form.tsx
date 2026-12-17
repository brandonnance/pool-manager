'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { LocalTime } from '@/components/local-time'
import type { SheetGame } from '@/lib/bowl/entry-rules'
import { bowlPicked } from '@/lib/bowl/sheet-view'
import { SUBMIT_FAILED_MESSAGE, SUBMIT_TIMEOUT_MS, readSubmitResponse } from '@/lib/bowl/submit-view'
import { Button } from '@/components/ui/button'
import { Stamp } from '@/components/brand/stamp'
import { BowlPicks } from './bowl-picks'

const ENTRY_URL = '/api/bowl/entry'

/**
 * The games an entry has no pick for (a bowl whose teams changed, or one added late): the
 * person picks just those. Saved on its own; the rest of the entry is untouched.
 * The token is the one in this page's URL; it goes only in the request body.
 *
 * The form stays mounted across a refresh while the entry still owes something, so what it
 * sends is worked out from the games listed now: a pick for a game that is gone (saved, or
 * dropped) or for a team no longer in it is never sent.
 */
export function RepickForm({
  slug, token, entryId, version, games, lockAt,
}: {
  slug: string
  token: string
  entryId: string
  version: string
  games: SheetGame[]
  lockAt: string
}) {
  const router = useRouter()
  const [picks, setPicks] = useState<Record<string, string>>({})
  const [sending, setSending] = useState(false)
  // `version`: the sheet version the notice was shown under; a stale notice goes once Reload brings a new one.
  const [notice, setNotice] = useState<{ message: string; reload: boolean; version: string } | null>(null)
  const [refreshing, startRefresh] = useTransition()
  const inFlight = useRef(false) // one request per press, even before `sending` re-renders the button
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; clearTimeout(timer.current) }
  }, [])

  // Only picks on a team still in a game still listed count, and only those are sent.
  const current: Record<string, string> = {}
  for (const g of games) if (bowlPicked(picks, g)) current[g.id] = picks[g.id]
  const picked = Object.keys(current).length
  const shown = notice && (!notice.reload || notice.version === version) ? notice : null
  const refresh = () => startRefresh(() => router.refresh())

  const pick = (gameId: string, teamId: string) => setPicks(p => {
    if (p[gameId] !== teamId) return { ...p, [gameId]: teamId }
    const next = { ...p }
    delete next[gameId] // pressing the picked team again clears the game
    return next
  })

  const save = async () => {
    if (inFlight.current || picked === 0) return
    inFlight.current = true
    setSending(true)
    setNotice(null)
    const sentVersion = version
    const sent = current
    const timeout = new AbortController()
    timer.current = setTimeout(() => timeout.abort(), SUBMIT_TIMEOUT_MS)
    let message: string | null = null
    let reload = false
    try {
      const res = await fetch(ENTRY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, token, entryId, action: 'repick', picks: sent, version: sentVersion }),
        signal: timeout.signal,
      })
      // The reader needs only the games, to place errors; here the first error is shown as text.
      const outcome = readSubmitResponse(res.status, await res.json().catch(() => null), { bowls: games })
      switch (outcome.kind) {
        case 'done': break
        case 'stale': message = outcome.message; reload = true; break
        case 'invalid': {
          const { other, games: byGame, fields } = outcome.errors
          message = other[0] ?? Object.values(byGame)[0] ?? Object.values(fields)[0] ?? SUBMIT_FAILED_MESSAGE
          break
        }
        case 'taken':
        case 'refused': message = outcome.message; break
        case 'failed': message = SUBMIT_FAILED_MESSAGE; break
      }
    } catch {
      message = SUBMIT_FAILED_MESSAGE // no reply, or none within the timeout
    } finally {
      clearTimeout(timer.current)
      inFlight.current = false
    }
    if (!mounted.current) return
    setSending(false)
    if (message === null) {
      // Saved: what was sent is owed no more. A pick made on another game while the save was on
      // its way stays. The button stays busy until the refresh lands.
      setPicks(p => Object.fromEntries(Object.entries(p).filter(([gameId]) => !(gameId in sent))))
      refresh()
    } else {
      setNotice({ message, reload, version: sentVersion })
    }
  }

  return (
    <div className="mt-4 border-t border-rule pt-4">
      <Stamp>Needs a pick</Stamp>
      <p className="mt-3 max-w-[60ch]">
        This entry has no pick for {games.length} {games.length === 1 ? 'game' : 'games'}. Pick before <LocalTime at={lockAt} />.
      </p>
      <BowlPicks bowls={games} picks={current} onPick={pick} />
      {shown && (
        <p role="alert" className="mt-3 text-sm text-stamp">
          {shown.message}
          {shown.reload && (
            <Button type="button" variant="outline" className="ml-3" disabled={refreshing} onClick={refresh}>Reload</Button>
          )}
        </p>
      )}
      <Button type="button" onClick={save} disabled={picked === 0 || sending || refreshing} className="mt-4 w-full md:w-auto">
        {games.length === 1 ? 'Save pick' : 'Save picks'}
      </Button>
    </div>
  )
}
