'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { RefreshCw } from 'lucide-react'

interface LiveScoringControlProps {
  gameId: string
  espnGameId: string | null
  currentStatus: string | null
}

/**
 * A multi-game pool's ESPN control for one game (commissioner only). A linked
 * game's score updates on its own while anyone has the pool open (the server's
 * page-view refresh); `Sync now` asks the server to read ESPN for this game
 * once and save it (POST /api/squares/sync-score). Nothing is written from the
 * browser, and nothing polls here.
 */
export function LiveScoringControl({ gameId, espnGameId, currentStatus }: LiveScoringControlProps) {
  const router = useRouter()
  const [isSyncing, setIsSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const syncNow = async () => {
    setIsSyncing(true)
    setError(null)
    try {
      const response = await fetch('/api/squares/sync-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sqGameId: gameId }),
      })
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string }
        setError(data.error || 'Sync failed. Try again.')
      }
      // Show what the server has, including a score saved before a later step failed
      router.refresh()
    } catch {
      setError('Could not reach the server. Try again.')
    } finally {
      setIsSyncing(false)
    }
  }

  if (!espnGameId) {
    return (
      <p className="w-full text-xs text-ink-muted">Link this game to its ESPN game to update scores on its own.</p>
    )
  }

  if (currentStatus === 'final') {
    return (
      <Badge variant="secondary" className="text-xs">
        ESPN: {espnGameId}
      </Badge>
    )
  }

  return (
    <div className="flex w-full flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={syncNow}
          disabled={isSyncing}
          className="min-h-11 gap-1.5 px-3 text-sm"
        >
          <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          Sync now
        </Button>
        <Badge variant="outline" className="font-mono text-xs">
          ESPN: {espnGameId}
        </Badge>
      </div>
      <p className="text-xs text-ink-muted">Updates on its own during the game</p>
      {error && (
        <p role="alert" className="text-xs font-semibold text-stamp">
          {error}
        </p>
      )}
    </div>
  )
}
