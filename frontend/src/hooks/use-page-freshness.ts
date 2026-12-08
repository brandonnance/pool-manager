'use client'

import { useCallback, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'

/** A tab hidden for at least this long may have missed realtime events */
export const HIDDEN_REFRESH_AFTER_MS = 15_000
/** At most one page refresh in this window, however many triggers fire */
export const MIN_REFRESH_GAP_MS = 5_000

// Shared by every caller on the page (the grid, the games list, the score
// refresher), so two components reacting to one tab return refresh once.
let lastRefreshAt = -Infinity

/** Runs `refresh` unless the page was refreshed in the last 5 seconds. */
export function refreshPageOnce(refresh: () => void): boolean {
  const now = Date.now()
  if (now - lastRefreshAt < MIN_REFRESH_GAP_MS) return false
  lastRefreshAt = now
  refresh()
  return true
}

export function resetPageFreshnessForTests() {
  lastRefreshAt = -Infinity
}

/**
 * Makes a public page catch up by itself after a phone sleeps or the
 * connection drops: refreshes the server render when the tab comes back after
 * 15 seconds hidden, when the browser comes back online, and when a realtime
 * channel rejoins (events sent while it was down are gone for good).
 *
 * Pass each realtime channel's status to `onChannelStatus(key, status)` from
 * `.subscribe(...)`, and call `forgetChannel(key)` when the component tears
 * that channel down on purpose, so opening it again is a first subscribe.
 */
export function usePageFreshness() {
  const router = useRouter()
  const routerRef = useRef(router)
  useEffect(() => {
    routerRef.current = router
  }, [router])

  const subscribed = useRef(new Set<string>())

  useEffect(() => {
    const refresh = () => refreshPageOnce(() => routerRef.current.refresh())
    let hiddenAt: number | null = null

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      const wasHiddenFor = hiddenAt === null ? 0 : Date.now() - hiddenAt
      hiddenAt = null
      if (wasHiddenFor >= HIDDEN_REFRESH_AFTER_MS) refresh()
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', refresh)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', refresh)
    }
  }, [])

  const onChannelStatus = useCallback((key: string, status: string) => {
    if (status !== 'SUBSCRIBED') return
    if (subscribed.current.has(key)) {
      refreshPageOnce(() => routerRef.current.refresh())
    }
    subscribed.current.add(key)
  }, [])

  const forgetChannel = useCallback((key: string) => {
    subscribed.current.delete(key)
  }, [])

  return { onChannelStatus, forgetChannel }
}
