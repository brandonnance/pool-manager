'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SheetGame } from '@/lib/bowl/entry-rules'
import { SUBMIT_FAILED_MESSAGE, SUBMIT_TIMEOUT_MS, readSubmitResponse } from '@/lib/bowl/submit-view'
import { Button } from '@/components/ui/button'
import { Stamp } from '@/components/brand/stamp'
import { BowlPicks } from './bowl-picks'

const ENTRY_URL = '/api/bowl/entry'

/**
 * The games an entry has no pick for (a bowl whose teams changed, or one added late): the
 * person picks just those. Saved on its own; the rest of the entry is untouched.
 * The token is the one in this page's URL; it goes only in the request body.
 */
export function RepickForm({
  slug, token, entryId, version, games, lockLabel,
}: {
  slug: string
  token: string
  entryId: string
  version: string
  games: SheetGame[]
  lockLabel: string
}) {
  const router = useRouter()
  const [picks, setPicks] = useState<Record<string, string>>({})
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState<{ message: string; reload: boolean } | null>(null)
  const inFlight = useRef(false) // one request per press, even before `sending` re-renders the button
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; clearTimeout(timer.current) }
  }, [])

  const picked = Object.keys(picks).length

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
    const timeout = new AbortController()
    timer.current = setTimeout(() => timeout.abort(), SUBMIT_TIMEOUT_MS)
    let message: string | null = null
    let reload = false
    try {
      const res = await fetch(ENTRY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, token, entryId, action: 'repick', picks, version }),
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
    if (message === null) router.refresh()
    else setNotice({ message, reload })
  }

  return (
    <div className="mt-4 border-t border-rule pt-4">
      <Stamp>Needs a pick</Stamp>
      <p className="mt-3 max-w-[60ch]">
        This entry has no pick for {games.length} {games.length === 1 ? 'game' : 'games'}. Pick before {lockLabel}.
      </p>
      <BowlPicks bowls={games} picks={picks} onPick={pick} />
      {notice && (
        <p role="alert" className="mt-3 text-sm text-stamp">
          {notice.message}
          {notice.reload && (
            <Button type="button" variant="outline" className="ml-3" onClick={() => router.refresh()}>Reload</Button>
          )}
        </p>
      )}
      <Button type="button" onClick={save} disabled={picked === 0 || sending} className="mt-4 w-full md:w-auto">
        {games.length === 1 ? 'Save pick' : 'Save picks'}
      </Button>
    </div>
  )
}
