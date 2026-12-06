'use client'

import { useEffect, useRef, useState } from 'react'
import type { Board } from '@/lib/bowl/board'
import { pollDelayMs } from '@/lib/bowl/board-view'

/**
 * The board route answers within its own 30 s limit; a request still open after this is given up
 * as a failure, so one stalled request can never stop the refresh for good.
 */
const REQUEST_TIMEOUT_MS = 40_000

/**
 * Starts from `initial`, then re-fetches GET /api/bowl/board?slug= on pollDelayMs. One request in
 * flight at a time; none while the tab is hidden; one at once when it becomes visible again. A
 * failed fetch keeps the last board; `stale` turns true after two failures in a row and false on
 * the next success.
 */
export function useBoard(slug: string, initial: Board): { board: Board; stale: boolean } {
  const [board, setBoard] = useState(initial)
  const [failures, setFailures] = useState(0)
  // The board the next delay is worked out from; read and written only inside the effect.
  const latest = useRef(initial)

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let giveUp: ReturnType<typeof setTimeout> | undefined
    let inFlight: AbortController | null = null

    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(poll, pollDelayMs(latest.current.games, new Date()))
    }

    // The next timer is set only once this request settles, so requests never overlap.
    async function poll() {
      timer = undefined
      // Hidden: wait for the tab to come back (onVisibility polls then).
      if (inFlight || document.visibilityState === 'hidden') return
      const request = new AbortController()
      inFlight = request
      giveUp = setTimeout(() => request.abort(), REQUEST_TIMEOUT_MS)
      let next: Board | null = null
      try {
        const res = await fetch(`/api/bowl/board?slug=${encodeURIComponent(slug)}`, { cache: 'no-store', signal: request.signal })
        if (res.ok) next = ((await res.json()) as { board?: Board }).board ?? null
      } catch {
        next = null
      } finally {
        clearTimeout(giveUp)
        inFlight = null
      }
      if (!alive) return
      if (next) {
        latest.current = next
        setBoard(next)
        setFailures(0)
      } else {
        setFailures(f => f + 1)
      }
      schedule()
    }

    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return
      clearTimeout(timer)
      void poll()
    }

    document.addEventListener('visibilitychange', onVisibility)
    schedule()
    return () => {
      alive = false
      clearTimeout(timer)
      clearTimeout(giveUp)
      inFlight?.abort()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [slug])

  return { board, stale: failures >= 2 }
}
