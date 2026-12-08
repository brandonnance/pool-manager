'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Wifi, WifiOff, RefreshCw, AlertCircle } from 'lucide-react'
import { applyEspnScore } from '@/lib/squares/live-sync'
import type { SyncScoreResponse } from '@/app/api/squares/sync-score/route'

interface LiveScoringControlProps {
  gameId: string
  sqPoolId: string
  espnGameId: string | null
  currentStatus: string | null
  paysHalftime: boolean
  reverseScoring: boolean
  rowNumbers: number[] | null
  colNumbers: number[] | null
  sport?: string
}

export function LiveScoringControl({
  gameId,
  sqPoolId,
  espnGameId,
  currentStatus,
  paysHalftime,
  reverseScoring,
  rowNumbers,
  colNumbers,
  sport,
}: LiveScoringControlProps) {
  const router = useRouter()
  const [isPolling, setIsPolling] = useState(false)
  const [lastSynced, setLastSynced] = useState<Date | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)
  const intervalRef = useRef<NodeJS.Timeout | null>(null)

  // Don't allow polling for games without ESPN ID or already final games
  const canPoll = !!espnGameId && currentStatus !== 'final'

  const syncScore = useCallback(async () => {
    if (!espnGameId || !rowNumbers || !colNumbers) return

    setIsSyncing(true)
    setError(null)

    try {
      // The route reads the ESPN id from the game row and checks this is the commissioner
      const sportParam = sport ? `&sport=${encodeURIComponent(sport)}` : ''
      const response = await fetch(`/api/squares/sync-score?sqGameId=${encodeURIComponent(gameId)}${sportParam}`)

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || 'Failed to fetch score')
      }

      const scoreData: SyncScoreResponse = await response.json()

      const result = await applyEspnScore(
        createClient(),
        { gameId, sqPoolId, paysHalftime, reverseScoring, rowNumbers, colNumbers },
        scoreData
      )

      if (result.final) {
        // Stop polling since game is final
        setIsPolling(false)
        if (intervalRef.current) {
          clearInterval(intervalRef.current)
          intervalRef.current = null
        }
      }

      if (result.error) {
        // The score may have saved even though the winners did not: show what is there
        router.refresh()
        throw new Error(result.error)
      }

      setLastSynced(new Date())
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed')
    } finally {
      setIsSyncing(false)
    }
  }, [espnGameId, gameId, sqPoolId, paysHalftime, reverseScoring, rowNumbers, colNumbers, router, sport])

  // Start/stop polling
  useEffect(() => {
    if (isPolling && canPoll) {
      // Sync immediately when starting
      syncScore()

      // Then poll every 30 seconds
      intervalRef.current = setInterval(syncScore, 30000)

      return () => {
        if (intervalRef.current) {
          clearInterval(intervalRef.current)
          intervalRef.current = null
        }
      }
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    }
  }, [isPolling, canPoll, syncScore])

  // Format last synced time
  const getLastSyncedText = () => {
    if (!lastSynced) return null
    const seconds = Math.floor((Date.now() - lastSynced.getTime()) / 1000)
    if (seconds < 60) return `${seconds}s ago`
    const minutes = Math.floor(seconds / 60)
    return `${minutes}m ago`
  }

  // No ESPN ID configured
  if (!espnGameId) {
    return null
  }

  // Game is already final
  if (currentStatus === 'final') {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="secondary" className="text-xs">
          ESPN: {espnGameId}
        </Badge>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <Badge variant="outline" className="text-xs font-mono">
        ESPN: {espnGameId}
      </Badge>

      {isPolling ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setIsPolling(false)}
          className="min-h-11 px-3 text-sm gap-1.5 bg-ledger-tint border-ledger/30 text-ledger hover:bg-ledger-tint"
        >
          <Wifi className="h-3 w-3" />
          Live
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setIsPolling(true)}
          disabled={!canPoll}
          className="min-h-11 px-3 text-sm gap-1.5"
        >
          <WifiOff className="h-3 w-3" />
          Start Live
        </Button>
      )}

      <Button
        variant="ghost"
        size="sm"
        onClick={syncScore}
        disabled={isSyncing}
        className="min-h-11 px-3 text-sm gap-1"
      >
        <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} />
        Sync
      </Button>

      {lastSynced && (
        <span className="text-xs text-muted-foreground">
          {getLastSyncedText()}
        </span>
      )}

      {error && (
        <div className="flex items-center gap-1 text-xs text-destructive">
          <AlertCircle className="h-3 w-3" />
          {error}
        </div>
      )}
    </div>
  )
}
