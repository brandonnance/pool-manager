'use client'

import { useCallback, useMemo, useSyncExternalStore } from 'react'

/** localStorage key holding a JSON array of the entry ids marked as yours on this device. */
export const myEntriesKey = (slug: string): string => `bowl-mine:${slug}`

// Storage can throw (blocked storage, some private modes). When a write is refused, the marks
// are kept in memory for this visit so a tap still shows.
const unsaved = new Map<string, string>()
const listeners = new Set<() => void>()

function read(key: string): string | null {
  if (unsaved.has(key)) return unsaved.get(key)!
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
    unsaved.delete(key)
  } catch {
    unsaved.set(key, value)
  }
  for (const l of listeners) l()
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  // Another tab marking an entry on the same board.
  window.addEventListener('storage', onChange)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** Unreadable or malformed storage reads as []. */
function parseIds(raw: string | null): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string'))] : []
  } catch {
    return []
  }
}

/**
 * The entries marked as yours on this device, in the order they were marked. Ids not in `known`
 * are ignored. The server render and the hydrating render both see [] (the server snapshot), so
 * they match; the marks stored on this device show right after.
 */
export function useMyEntries(slug: string, known: string[]): { mine: string[]; toggle: (entryId: string) => void } {
  const key = myEntriesKey(slug)
  const raw = useSyncExternalStore(subscribe, () => read(key), () => null)
  const knownSet = useMemo(() => new Set(known), [known])
  const mine = useMemo(() => parseIds(raw).filter(id => knownSet.has(id)), [raw, knownSet])

  const toggle = useCallback(
    (entryId: string) => {
      if (!knownSet.has(entryId)) return
      // Read at the moment of the tap, so two quick taps never undo each other.
      const current = parseIds(read(key)).filter(id => knownSet.has(id))
      const next = current.includes(entryId) ? current.filter(id => id !== entryId) : [...current, entryId]
      write(key, JSON.stringify(next))
    },
    [key, knownSet],
  )

  return { mine, toggle }
}

/**
 * Adds `entryIds` to the entries marked as yours on this device, keeping every id already marked
 * (in their order, new ones after). Storage that cannot be read or written is ignored, as above.
 */
export function markEntriesMine(slug: string, entryIds: string[]): void {
  const key = myEntriesKey(slug)
  const current = parseIds(read(key))
  const next = [...current, ...entryIds.filter(id => !current.includes(id))]
  if (next.length === current.length && read(key) !== null) return
  write(key, JSON.stringify(next))
}
