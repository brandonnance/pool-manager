'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { formatSlugInput, validateSlugFormat } from '@/lib/slug'
import { squaresEventName } from '@/lib/squares/labels'
import { lockNumbers } from '@/lib/squares/pool-controls'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Copy, ExternalLink, Lock, Edit2, Check, X, Trophy, CheckCircle2 } from 'lucide-react'

interface PoolSettingsProps {
  sqPoolId: string
  poolId: string
  publicSlug: string | null
  numbersLocked: boolean
  reverseScoring: boolean
  mode: string | null
  /** sq_pools.event_type; omitted by single-game pools */
  eventType?: string | null
  /** The pool's games, so a college pool can be named for what it holds (playoff only, or bowls too) */
  games?: Array<{ round: string; included?: boolean | null }>
  scoringMode: string | null
  poolStatus: string
  onBulkAssignClick: () => void
  isSuperAdmin?: boolean
  allGamesFinal?: boolean
  finalGamesCount?: number
  totalGamesCount?: number
  /** A game is being played or finished: reverse scoring can no longer change */
  anyGameStarted?: boolean
}

// Random first names for auto-fill
const RANDOM_NAMES = [
  'Alice', 'Bob', 'Charlie', 'Diana', 'Eve', 'Frank', 'Grace', 'Henry',
  'Ivy', 'Jack', 'Kate', 'Leo', 'Maya', 'Noah', 'Olivia', 'Paul',
  'Quinn', 'Ruby', 'Sam', 'Tina', 'Uma', 'Victor', 'Wendy', 'Xavier',
  'Yara', 'Zack', 'Anna', 'Ben', 'Chloe', 'Dan', 'Emma', 'Finn',
  'Gina', 'Hugo', 'Iris', 'Jake', 'Kim', 'Liam', 'Mia', 'Nick'
]

export function PoolSettings({
  sqPoolId,
  poolId,
  publicSlug,
  numbersLocked,
  reverseScoring,
  mode,
  eventType = null,
  games,
  scoringMode,
  poolStatus,
  onBulkAssignClick,
  isSuperAdmin = false,
  allGamesFinal = false,
  finalGamesCount = 0,
  totalGamesCount = 0,
  anyGameStarted = false,
}: PoolSettingsProps) {
  const router = useRouter()
  const [isLocking, setIsLocking] = useState(false)
  const [isCompleting, setIsCompleting] = useState(false)
  const [isUpdatingSlug, setIsUpdatingSlug] = useState(false)
  const [isUpdatingReverse, setIsUpdatingReverse] = useState(false)
  const [isAutoFilling, setIsAutoFilling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  // Slug editing
  const [isEditingSlug, setIsEditingSlug] = useState(false)
  const [slugInput, setSlugInput] = useState(publicSlug ?? '')

  // Use state for publicUrl to avoid hydration mismatch
  const [publicUrl, setPublicUrl] = useState<string | null>(
    publicSlug ? `/view/${publicSlug}` : null
  )

  // Update publicUrl with full origin after mount (client-side only)
  useEffect(() => {
    if (publicSlug) {
      setPublicUrl(`${window.location.origin}/view/${publicSlug}`)
    }
  }, [publicSlug])

  const copyToClipboard = async () => {
    if (!publicUrl) return
    try {
      await navigator.clipboard.writeText(publicUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Failed to copy to clipboard')
    }
  }

  const handleLockNumbers = async () => {
    if (numbersLocked) return
    if (
      !confirm(
        'Lock the numbers? This draws the row and column numbers for everyone to see. It cannot be undone and the numbers cannot be drawn again.'
      )
    ) {
      return
    }

    setIsLocking(true)
    setError(null)

    const result = await lockNumbers(createClient(), { sqPoolId, poolId })
    if (!result.ok) {
      setError(result.error)
      setIsLocking(false)
      // Locked from another tab or by another commissioner: show that grid
      if (result.alreadyLocked) router.refresh()
      return
    }

    // Don't set isLocking to false - let the page refresh with new numbersLocked state
    // which will show the "Locked" badge instead of the button
    router.refresh()
  }

  const handleUpdateSlug = async () => {
    const trimmedSlug = slugInput.trim().toLowerCase()
    const slugValidation = validateSlugFormat(trimmedSlug)
    if (slugValidation) {
      setError(slugValidation)
      return
    }

    setIsUpdatingSlug(true)
    setError(null)

    const supabase = createClient()

    const { error: updateError } = await supabase
      .from('sq_pools')
      .update({ public_slug: trimmedSlug })
      .eq('id', sqPoolId)

    if (updateError) {
      if (updateError.code === '23505') {
        setError('This slug is already in use. Please choose a different one.')
      } else {
        setError(updateError.message)
      }
      setIsUpdatingSlug(false)
      return
    }

    setIsUpdatingSlug(false)
    setIsEditingSlug(false)
    router.refresh()
  }

  const handleToggleReverse = async (checked: boolean) => {
    // Once the numbers are out, this changes what every square is worth
    if (
      numbersLocked &&
      !confirm(
        checked
          ? 'The numbers are already drawn. Turn reverse scoring ON for every game in this pool?'
          : 'The numbers are already drawn. Turn reverse scoring OFF for every game in this pool?'
      )
    ) {
      return
    }
    setIsUpdatingReverse(true)
    setError(null)

    const supabase = createClient()

    const { error: updateError } = await supabase
      .from('sq_pools')
      .update({ reverse_scoring: checked })
      .eq('id', sqPoolId)

    if (updateError) {
      setError(updateError.message)
      setIsUpdatingReverse(false)
      return
    }

    setIsUpdatingReverse(false)
    router.refresh()
  }

  // Auto-fill all empty squares with random names (super admin only)
  const handleAutoFill = async () => {
    setIsAutoFilling(true)
    setError(null)

    const supabase = createClient()

    // Get existing squares
    const { data: existingSquares } = await supabase
      .from('sq_squares')
      .select('row_index, col_index')
      .eq('sq_pool_id', sqPoolId)

    const existingSet = new Set(
      (existingSquares ?? []).map((sq) => `${sq.row_index}-${sq.col_index}`)
    )

    // Build inserts for all empty squares
    const inserts: Array<{
      sq_pool_id: string
      row_index: number
      col_index: number
      participant_name: string
      verified: boolean
    }> = []

    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 10; col++) {
        const key = `${row}-${col}`
        if (!existingSet.has(key)) {
          const randomName = RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)]
          inserts.push({
            sq_pool_id: sqPoolId,
            row_index: row,
            col_index: col,
            participant_name: randomName,
            verified: true,
          })
        }
      }
    }

    if (inserts.length === 0) {
      setError('All squares are already assigned')
      setIsAutoFilling(false)
      return
    }

    const { error: insertError } = await supabase
      .from('sq_squares')
      .insert(inserts)

    if (insertError) {
      setError(insertError.message)
      setIsAutoFilling(false)
      return
    }

    setIsAutoFilling(false)
    router.refresh()
  }

  const handleComplete = async () => {
    if (!confirm('Are you sure you want to complete this pool? This will finalize the grid and no more scores can be entered.')) {
      return
    }

    setIsCompleting(true)
    setError(null)

    const supabase = createClient()

    const { error: updateError } = await supabase
      .from('pools')
      .update({ status: 'completed' })
      .eq('id', poolId)

    if (updateError) {
      setError(updateError.message)
      setIsCompleting(false)
      return
    }

    router.refresh()
  }

  const isCompleted = poolStatus === 'completed'

  // Completed pools show a read-only archive view
  if (isCompleted) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Trophy className="size-5 text-amber-500" />
            <CardTitle className="text-base">Pool Complete</CardTitle>
          </div>
          <CardDescription>
            This pool has been finalized. No further changes can be made.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Public URL (read-only) */}
          {publicUrl && (
            <div className="space-y-2">
              <Label>Public View URL</Label>
              <div className="p-3 bg-muted rounded-md border">
                <p className="text-sm font-mono break-all text-foreground">
                  {publicUrl}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={copyToClipboard}
                  className="w-full"
                >
                  {copied ? (
                    <>
                      <Check className="size-4 mr-1.5" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="size-4 mr-1.5" />
                      Copy Link
                    </>
                  )}
                </Button>
                <Button size="sm" variant="outline" className="w-full" asChild>
                  <a href={publicUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-4 mr-1.5" />
                    Open
                  </a>
                </Button>
              </div>
            </div>
          )}

          {/* Pool info summary */}
          <div className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Games</span>
              <span>{totalGamesCount} final</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Reverse Scoring</span>
              <span>{reverseScoring ? 'Yes' : 'No'}</span>
            </div>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Pool Settings</CardTitle>
        <CardDescription>
          {squaresEventName({ mode, event_type: eventType }, games)}
          {mode === 'single_game' && (
            <>
              {' - '}
              {scoringMode === 'score_change' ? 'Every Score' : scoringMode === 'hybrid' ? 'Every Score + Quarter' : 'Quarter'} Scoring
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Public URL */}
        <div className="space-y-3">
          <Label>Public View URL</Label>
          {isEditingSlug ? (
            <div className="space-y-2">
              <div className="flex gap-2">
                <Input
                  value={slugInput}
                  onChange={(e) => setSlugInput(formatSlugInput(e.target.value))}
                  placeholder="your-pool-name"
                  disabled={isUpdatingSlug}
                  className="flex-1"
                />
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={handleUpdateSlug}
                  disabled={isUpdatingSlug}
                  className="flex-1"
                >
                  <Check className="size-4 mr-1" />
                  {isUpdatingSlug ? 'Saving...' : 'Save'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setIsEditingSlug(false)
                    setSlugInput(publicSlug ?? '')
                  }}
                  disabled={isUpdatingSlug}
                  className="flex-1"
                >
                  <X className="size-4 mr-1" />
                  Cancel
                </Button>
              </div>
            </div>
          ) : publicUrl ? (
            <div className="space-y-2">
              {/* URL Display - full width, wrapped */}
              <div className="p-3 bg-muted rounded-md border">
                <p className="text-sm font-mono break-all text-foreground">
                  {publicUrl}
                </p>
              </div>
              {/* Action buttons - full width row */}
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={copyToClipboard}
                  className="w-full"
                >
                  {copied ? (
                    <>
                      <Check className="size-4 mr-1.5" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="size-4 mr-1.5" />
                      Copy Link
                    </>
                  )}
                </Button>
                <Button size="sm" variant="outline" className="w-full" asChild>
                  <a href={publicUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-4 mr-1.5" />
                    Open
                  </a>
                </Button>
              </div>
              {!numbersLocked && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setIsEditingSlug(true)}
                  className="w-full text-muted-foreground"
                >
                  <Edit2 className="size-4 mr-1.5" />
                  Edit URL Slug
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <Input
                value={slugInput}
                onChange={(e) => setSlugInput(formatSlugInput(e.target.value))}
                placeholder="your-pool-name"
                disabled={isUpdatingSlug}
              />
              <p className="text-xs text-muted-foreground">
                Your URL will be: {typeof window !== 'undefined' ? window.location.origin : ''}/view/<span className="font-medium">{slugInput || 'your-pool-name'}</span>
              </p>
              <Button
                onClick={handleUpdateSlug}
                disabled={isUpdatingSlug || !slugInput.trim()}
                className="w-full"
              >
                {isUpdatingSlug ? 'Saving...' : 'Set Public URL'}
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Share this URL with participants to view the grid
          </p>
        </div>

        {/* Lock Numbers */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <Label>Grid Numbers</Label>
              <p className="text-xs text-muted-foreground">
                {numbersLocked
                  ? 'Numbers have been assigned'
                  : 'Lock to randomly assign row/column numbers'}
              </p>
            </div>
            {numbersLocked ? (
              <Badge variant="default" className="gap-1">
                <Lock className="size-3" />
                Locked
              </Badge>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleLockNumbers}
                disabled={isLocking}
              >
                {isLocking ? 'Locking...' : 'Lock Numbers'}
              </Button>
            )}
          </div>
        </div>

        {/* Reverse Scoring */}
        <div className="flex items-center justify-between">
          <div>
            <Label>Reverse Scoring</Label>
            <p className="text-xs text-muted-foreground">
              {anyGameStarted
                ? 'Set for the whole pool. It cannot change now that a game has started.'
                : 'Award winners for both forward and reverse digit matches'}
            </p>
          </div>
          <Switch
            checked={reverseScoring}
            onCheckedChange={handleToggleReverse}
            disabled={isUpdatingReverse || anyGameStarted}
            aria-label="Reverse scoring"
          />
        </div>

        {/* Bulk Assign */}
        <div className="pt-2 border-t">
          <Button
            variant="outline"
            className="w-full"
            onClick={onBulkAssignClick}
          >
            Bulk Assign Squares
          </Button>
        </div>

        {/* Super Admin Auto-Fill (testing) */}
        {isSuperAdmin && (
          <div className="pt-2 border-t border-dashed">
            <Button
              variant="destructive"
              size="sm"
              className="w-full"
              onClick={handleAutoFill}
              disabled={isAutoFilling}
            >
              {isAutoFilling ? 'Filling...' : '🧪 Auto-Fill (Super Admin)'}
            </Button>
            <p className="text-xs text-muted-foreground mt-1 text-center">
              Fills empty squares with random names
            </p>
          </div>
        )}

        {/* Complete Pool */}
        {poolStatus === 'locked' && (
          <div className="pt-2 border-t">
            {allGamesFinal ? (
              <Button
                onClick={handleComplete}
                disabled={isCompleting}
                className="w-full"
              >
                <CheckCircle2 className="size-4 mr-1.5" />
                {isCompleting ? 'Completing...' : 'Complete Pool'}
              </Button>
            ) : totalGamesCount === 0 ? (
              <div className="text-sm text-muted-foreground bg-muted rounded-md p-3">
                <p className="font-medium">No games yet</p>
                <p className="text-xs mt-1">
                  The pool can be completed once its games are added and final.
                </p>
              </div>
            ) : (
              <div className="text-sm text-muted-foreground bg-muted rounded-md p-3">
                <p className="font-medium">Games in progress</p>
                <p className="text-xs mt-1">
                  {finalGamesCount} of {totalGamesCount} games final
                </p>
              </div>
            )}
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}
