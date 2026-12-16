'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Selection } from '@/lib/desperation/types'

type Picks = Record<string, Selection>
/** null: the pick was cleared */
type Choice = Selection | null

/** A save the server refused, or (no `status`) one we never heard back about. */
export interface SaveFailure {
  status?: number
  locked?: boolean
  error?: string
}

/** Give up on a save after this long, so a hung one can't hold back the next tap on its game. */
const SAVE_TIMEOUT_MS = 20_000

function put(picks: Picks, gameId: string, choice: Choice): Picks {
  const next = { ...picks }
  if (choice === null) delete next[gameId]
  else next[gameId] = choice
  return next
}

function post(token: string, gameId: string, selection: Choice, init: RequestInit) {
  return fetch('/api/desperation/pick', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, gameId, selection }),
    ...init,
  })
}

/** Save one pick. Answers what the server now holds for that game, or why it didn't save. */
async function savePick(token: string, gameId: string, choice: Choice): Promise<{ holds: Choice } | { failure: SaveFailure }> {
  const giveUp = new AbortController()
  const timer = setTimeout(() => giveUp.abort(), SAVE_TIMEOUT_MS)
  try {
    const res = await post(token, gameId, choice, { signal: giveUp.signal })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return { failure: { status: res.status, locked: !!data?.locked, error: data?.error } }
    // picks null: saved, but the server couldn't read the week back. What we sent is right.
    return { holds: data.picks ? (data.picks[gameId] ?? null) : choice }
  } catch {
    return { failure: {} }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The player's own picks on screen, and saving them.
 *
 * Every game is on its own: an answer about one game never changes another. One save per game is
 * on its way at a time, and a tap made meanwhile is sent when it ends, so the last tap is the one
 * that sticks. A board refresh never overrules a tap or a save that happened after it was asked for.
 */
export function usePicks(token: string, initial: Picks, onFailure: (failure: SaveFailure) => void) {
  const [picks, setPicks] = useState<Picks>(initial)
  const [saving, setSaving] = useState<Set<string>>(new Set())
  /** Games with a save on its way: the newest tap, and what was last sent. */
  const open = useRef(new Map<string, { wanted: Choice; sent: Choice }>())
  /** What the server is known to hold. */
  const known = useRef<Picks>(initial)
  /** When each game's last save ended, on a counter that also stamps refreshes. */
  const ended = useRef(new Map<string, number>())
  const clock = useRef(0)
  /** The latest onFailure: a save can fail long after the tap, with the player on another week. */
  const report = useRef(onFailure)
  useEffect(() => { report.current = onFailure })

  /** Call when asking for a board; give the returned function the picks it comes back with. */
  const refreshing = useCallback(() => {
    const asked = ++clock.current
    return (server: Picks) => {
      let next = server
      for (const gameId of open.current.keys()) next = put(next, gameId, known.current[gameId] ?? null)
      for (const [gameId, at] of ended.current) if (at > asked) next = put(next, gameId, known.current[gameId] ?? null)
      known.current = next
      for (const [gameId, { wanted }] of open.current) next = put(next, gameId, wanted)
      setPicks(next)
    }
  }, [])

  const pick = async (gameId: string, choice: Choice) => {
    setPicks((p) => put(p, gameId, choice))
    const underway = open.current.get(gameId)
    if (underway) {
      underway.wanted = choice
      return
    }

    const save = { wanted: choice, sent: choice }
    open.current.set(gameId, save)
    setSaving((s) => new Set(s).add(gameId))
    let result
    do {
      save.sent = save.wanted
      result = await savePick(token, gameId, save.sent)
      if ('holds' in result) known.current = put(known.current, gameId, result.holds)
    } while (save.wanted !== save.sent)
    open.current.delete(gameId)
    ended.current.set(gameId, ++clock.current)

    setPicks((p) => put(p, gameId, known.current[gameId] ?? null))
    setSaving((s) => { const n = new Set(s); n.delete(gameId); return n })
    if ('failure' in result) report.current(result.failure)
  }

  // Leaving the page: send any tap still waiting its turn, in a request that outlives the page
  useEffect(() => {
    const send = () => {
      for (const [gameId, { wanted, sent }] of open.current) {
        if (wanted !== sent) post(token, gameId, wanted, { keepalive: true }).catch(() => {})
      }
    }
    window.addEventListener('pagehide', send)
    return () => window.removeEventListener('pagehide', send)
  }, [token])

  return { picks, saving, pick, refreshing }
}
