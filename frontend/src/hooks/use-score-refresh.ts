'use client'

import { useEffect, useRef } from 'react'

interface Options {
  /** Only bowl-season pools refresh this way */
  enabled: boolean
  /** Ask straight away on mount (pages whose server render did not already refresh) */
  immediate?: boolean
  /** Called when the refresh changed a score or a winner */
  onChanged?: () => void
}

const INTERVAL_MS = 60_000

/**
 * Keeps a bowl-season pool's scores moving while its page is open: asks the
 * server to refresh about once a minute while the tab is visible, and again
 * when the tab comes back into view. The server makes at most one ESPN call a
 * minute per pool however many tabs ask.
 */
export function useScoreRefresh(sqPoolId: string, { enabled, immediate = false, onChanged }: Options) {
  const onChangedRef = useRef(onChanged)
  useEffect(() => {
    onChangedRef.current = onChanged
  }, [onChanged])

  useEffect(() => {
    if (!enabled) return
    let stopped = false

    const refresh = async () => {
      if (stopped || document.visibilityState !== 'visible') return
      try {
        const response = await fetch('/api/squares/refresh-scores', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sqPoolId }),
        })
        if (!response.ok) return
        const result = (await response.json()) as { gamesUpdated?: number; winnersUpdated?: number }
        if (!stopped && ((result.gamesUpdated ?? 0) > 0 || (result.winnersUpdated ?? 0) > 0)) {
          onChangedRef.current?.()
        }
      } catch {
        // Offline or a dropped request: the next tick tries again
      }
    }

    if (immediate) refresh()
    const timer = setInterval(refresh, INTERVAL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [sqPoolId, enabled, immediate])
}
