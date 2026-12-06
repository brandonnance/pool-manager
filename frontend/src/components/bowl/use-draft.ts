'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { reconcileDraft, type Draft, type Sheet } from '@/lib/bowl/entry-rules'

// Storage can throw (blocked storage, private modes, a full quota); the form works without it.
function readDraft(key: string): Partial<Draft> | null {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as Partial<Draft>) : null
  } catch {
    return null
  }
}

function writeDraft(key: string, draft: Draft): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

/**
 * The entry being filled in, saved on this device on every change.
 *
 * - The server and the first browser render show only `initial`; the draft saved on this
 *   device loads once, after mount (storage can't be read on the server).
 * - A change made before that load lands on top of the saved draft, never over it.
 * - A new `sheet` (after a refresh) keeps every pick that still applies to it.
 * - With `persist` false (editing a saved entry) nothing is read from or written to storage, and `saved` stays true.
 * - Writes happen on change, never from an effect: an effect would save the empty first
 *   render over the stored draft before it had loaded.
 */
export function useDraft(sheet: Sheet, initial: Partial<Draft> | undefined, storageKey: string, persist = true) {
  const [draft, setDraft] = useState<Draft>(() => reconcileDraft(initial ?? null, sheet))
  const [saved, setSaved] = useState(true) // false when this browser refused the last write
  const loaded = useRef(false)

  // A refreshed sheet arrives as a new prop: reconcile what's here instead of reloading.
  const [sheetShown, setSheetShown] = useState(sheet)
  if (sheetShown !== sheet) {
    setSheetShown(sheet)
    setDraft(d => reconcileDraft(d, sheet))
  }

  const loadSaved = (): Draft => {
    loaded.current = true
    const stored = persist ? readDraft(storageKey) : null
    // `initial` may be a whole existing entry, so it replaces what was saved, field by field.
    return reconcileDraft(initial ? { ...stored, ...initial } : stored, sheet)
  }

  const loadOnce = useEffectEvent(() => {
    if (!loaded.current) setDraft(loadSaved())
  })
  useEffect(() => {
    loadOnce()
  }, [])

  const update = (change: (d: Draft) => Draft) => {
    const next = change(loaded.current ? draft : loadSaved())
    setDraft(next)
    if (persist) setSaved(writeDraft(storageKey, next))
  }

  return { draft, saved, update }
}
