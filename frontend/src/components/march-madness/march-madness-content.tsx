'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { LocalTime } from '@/components/local-time'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Copy, ExternalLink, Check, X, Edit2, CheckCircle2, Trophy } from 'lucide-react'
import { BracketView } from './bracket-view'
import { StandingsTable } from './standings-table'
import { TeamDrawDisplay } from './team-draw-display'
import { RandomDrawButton } from './random-draw-button'
import { LinkTeamsButton } from './link-teams-button'
import type { MmGame, MmEntry, MmPoolTeam } from './game-card'

interface MmPool {
  id: string
  pool_id: string
  tournament_year: number
  draw_completed: boolean
  draw_completed_at: string | null
  teams_linked: boolean
  sweet16_payout_pct: number
  elite8_payout_pct: number
  final4_payout_pct: number
  runnerup_payout_pct: number
  champion_payout_pct: number
  push_rule: string
  auto_sync_enabled: boolean
  public_slug: string | null
}

interface MarchMadnessContentProps {
  mmPool: MmPool
  poolId: string
  poolStatus: string
  entries: MmEntry[]
  poolTeams: MmPoolTeam[]
  games: MmGame[]
  currentUserId: string
  isCommissioner: boolean
}

// Commissioner Tools Card with Public URL management
interface CommissionerToolsCardProps {
  mmPoolId: string
  poolId: string
  poolStatus: string
  publicSlug: string | null
  allGamesFinal: boolean
  finalGamesCount: number
  totalGamesCount: number
}

function CommissionerToolsCard({ mmPoolId, poolId, poolStatus, publicSlug, allGamesFinal, finalGamesCount, totalGamesCount }: CommissionerToolsCardProps) {
  const router = useRouter()
  const [isEditingSlug, setIsEditingSlug] = useState(false)
  const [slugInput, setSlugInput] = useState(publicSlug ?? '')
  const [isUpdatingSlug, setIsUpdatingSlug] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [origin, setOrigin] = useState('')
  const [isCompleting, setIsCompleting] = useState(false)

  const handleComplete = async () => {
    if (!confirm('Finish the pool? The standings are final and no more scores can be entered. This cannot be undone.')) {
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

  // Set origin on client-side only to avoid hydration mismatch
  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  const publicUrl = publicSlug && origin
    ? `${origin}/view/mm/${publicSlug}`
    : null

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

  const handleUpdateSlug = async () => {
    const trimmedSlug = slugInput.trim().toLowerCase()
    if (!trimmedSlug) {
      setError('Please enter a valid slug')
      return
    }

    // Validate format
    if (!/^[a-z0-9-]+$/.test(trimmedSlug)) {
      setError('Slug can only contain lowercase letters, numbers, and hyphens')
      return
    }
    if (trimmedSlug.length < 3 || trimmedSlug.length > 50) {
      setError('Slug must be between 3 and 50 characters')
      return
    }

    setIsUpdatingSlug(true)
    setError(null)

    const supabase = createClient()

    const { error: updateError } = await supabase
      .from('mm_pools')
      .update({ public_slug: trimmedSlug })
      .eq('id', mmPoolId)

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

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-lg">Commissioner Tools</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Action buttons */}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/pools/${poolId}/march-madness/games`}>
              Enter Scores
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/pools/${poolId}/march-madness/entries`}>
              Manage Entries
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/pools/${poolId}/march-madness/setup`}>
              Edit Teams
            </Link>
          </Button>
        </div>

        {/* Public URL Section */}
        <div className="pt-4 border-t space-y-3">
          <Label>Public View URL</Label>
          {isEditingSlug ? (
            <div className="space-y-2">
              <div className="flex gap-2">
                <Input
                  value={slugInput}
                  onChange={(e) => setSlugInput(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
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
                    setError(null)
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
              {/* URL Display */}
              <div className="p-3 bg-muted rounded-md border">
                <p className="text-sm font-mono break-all text-foreground">
                  {publicUrl}
                </p>
              </div>
              {/* Action buttons */}
              <div className="grid grid-cols-3 gap-2">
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
                      Copy
                    </>
                  )}
                </Button>
                <Button size="sm" variant="outline" className="w-full" asChild>
                  <a href={publicUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-4 mr-1.5" />
                    Open
                  </a>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setIsEditingSlug(true)}
                  className="w-full"
                >
                  <Edit2 className="size-4 mr-1.5" />
                  Edit
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Input
                value={slugInput}
                onChange={(e) => setSlugInput(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                placeholder="your-pool-name"
                disabled={isUpdatingSlug}
              />
              <p className="text-xs text-muted-foreground">
                Your URL will be: {origin}/view/mm/<span className="font-medium">{slugInput || 'your-pool-name'}</span>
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
            Share this URL with participants to view the bracket
          </p>

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>

        {/* Finish the pool: also on the status strip of the pool's own page */}
        {poolStatus !== 'completed' && (
          <div className="pt-4 border-t">
            {allGamesFinal ? (
              <Button
                onClick={handleComplete}
                disabled={isCompleting}
                className="w-full"
              >
                <CheckCircle2 className="size-4 mr-1.5" />
                {isCompleting ? 'Finishing...' : 'Finish the pool'}
              </Button>
            ) : (
              <div className="text-sm text-muted-foreground bg-muted rounded-md p-3">
                <p className="font-medium">Tournament in progress</p>
                <p className="text-xs mt-1">
                  {finalGamesCount} of {totalGamesCount} games final. You can finish the pool once all of them are.
                </p>
              </div>
            )}
          </div>
        )}

        {poolStatus === 'completed' && (
          <div className="pt-4 border-t">
            <div className="flex items-center gap-2 text-sm bg-amber-50 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200 rounded-md p-3 border border-amber-200 dark:border-amber-900">
              <Trophy className="size-4" />
              <span className="font-medium">Finished</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export function MarchMadnessContent({
  mmPool,
  poolId,
  poolStatus,
  entries,
  poolTeams,
  games,
  currentUserId,
  isCommissioner,
}: MarchMadnessContentProps) {
  const [activeTab, setActiveTab] = useState('bracket')

  // Calculate stats
  const aliveCount = entries.filter(e => !e.eliminated).length
  const completedGames = games.filter(g => g.status === 'final').length
  const totalGames = games.length

  // Determine current round
  const roundDefs = [
    { round: 'R64', label: 'Round of 64' },
    { round: 'R32', label: 'Round of 32' },
    { round: 'S16', label: 'Sweet 16' },
    { round: 'E8', label: 'Elite 8' },
    { round: 'F4', label: 'Final Four' },
    { round: 'Final', label: 'Championship' },
  ]

  const currentRound = (() => {
    for (const def of roundDefs) {
      const roundGames = games.filter(g => g.round === def.round)
      if (roundGames.length === 0) continue
      const allFinal = roundGames.every(g => g.status === 'final')
      if (!allFinal) return def
    }
    return roundDefs[roundDefs.length - 1]
  })()

  const currentRoundGames = games.filter(g => g.round === currentRound.round)
  const currentRoundPending = currentRoundGames.filter(g => g.status !== 'final').length

  // Check setup status
  const teamsReady = poolTeams.length === 64
  const entriesReady = entries.length === 64
  const drawDone = mmPool.draw_completed
  const teamsLinked = mmPool.teams_linked

  // Pool is fully set up only when draw is done AND teams are linked
  const needsSetup = !drawDone || !teamsLinked

  if (needsSetup && isCommissioner) {
    // Determine which flow we're in based on current state
    const isPreDrawDone = drawDone && !teamsLinked // positions assigned, awaiting teams
    const hasPartialTeams = poolTeams.length > 0 && poolTeams.length < 64

    // Step numbering
    let stepNum = 1

    return (
      <Card>
        <CardHeader>
          <CardTitle>Pool Setup Required</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-3">
            {/* Step: Add Entries */}
            <div className="flex items-center gap-3">
              <div className={`w-6 h-6 rounded-full flex items-center justify-center text-sm ${
                entriesReady ? 'bg-ledger-tint text-ledger' : 'bg-muted text-muted-foreground'
              }`}>
                {entriesReady ? '✓' : stepNum}
              </div>
              <div className="flex-1">
                <p className="font-medium">Add 64 Entries</p>
                <p className="text-sm text-muted-foreground">
                  {entries.length}/64 participant names added
                </p>
              </div>
              {!entriesReady && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/pools/${poolId}/march-madness/entries`}>
                    Add Entries
                  </Link>
                </Button>
              )}
            </div>

            {/* Step: Run Draw (position or traditional) */}
            {(() => { stepNum++; return null })()}
            <div className="flex items-center gap-3">
              <div className={`w-6 h-6 rounded-full flex items-center justify-center text-sm ${
                drawDone ? 'bg-ledger-tint text-ledger' : 'bg-muted text-muted-foreground'
              }`}>
                {drawDone ? '✓' : stepNum}
              </div>
              <div className="flex-1">
                <p className="font-medium">
                  {teamsReady && !drawDone ? 'Run Random Draw' : drawDone ? 'Position Draw' : 'Run Position Draw'}
                </p>
                <p className="text-sm text-muted-foreground">
                  {drawDone
                    ? <>Completed {mmPool.draw_completed_at && <LocalTime at={mmPool.draw_completed_at} as="date" />}</>
                    : teamsReady
                      ? 'Assign teams to entries randomly'
                      : 'Assign bracket positions (region + seed) before teams are announced'}
                </p>
              </div>
              {entriesReady && !drawDone && (
                <RandomDrawButton
                  mmPoolId={mmPool.id}
                  entryCount={entries.length}
                  teamCount={poolTeams.length}
                  drawCompleted={mmPool.draw_completed}
                />
              )}
            </div>

            {/* Step: Add Teams (only shown if draw done without teams, or teams not yet ready) */}
            {(isPreDrawDone || (!drawDone && !teamsReady)) && (
              <>
                {(() => { stepNum++; return null })()}
                <div className="flex items-center gap-3">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-sm ${
                    teamsReady ? 'bg-ledger-tint text-ledger' : 'bg-muted text-muted-foreground'
                  }`}>
                    {teamsReady ? '✓' : stepNum}
                  </div>
                  <div className="flex-1">
                    <p className="font-medium">Add 64 Teams</p>
                    <p className="text-sm text-muted-foreground">
                      {poolTeams.length}/64 teams added
                    </p>
                  </div>
                  {!teamsReady && (
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/pools/${poolId}/march-madness/setup`}>
                        Add Teams
                      </Link>
                    </Button>
                  )}
                </div>
              </>
            )}

            {/* Step: Link Teams (only in pre-draw flow) */}
            {isPreDrawDone && (
              <>
                {(() => { stepNum++; return null })()}
                <div className="flex items-center gap-3">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-sm ${
                    teamsLinked ? 'bg-ledger-tint text-ledger' : 'bg-muted text-muted-foreground'
                  }`}>
                    {teamsLinked ? '✓' : stepNum}
                  </div>
                  <div className="flex-1">
                    <p className="font-medium">Link Teams to Entries</p>
                    <p className="text-sm text-muted-foreground">
                      {teamsLinked ? 'Completed' : 'Match loaded teams to position assignments'}
                    </p>
                  </div>
                  {teamsReady && !teamsLinked && (
                    <LinkTeamsButton
                      mmPoolId={mmPool.id}
                      teamCount={poolTeams.length}
                      teamsLinked={mmPool.teams_linked}
                    />
                  )}
                </div>
              </>
            )}
          </div>

          {/* Show position assignments after pre-draw */}
          {isPreDrawDone && (
            <div className="mt-6">
              <TeamDrawDisplay
                entries={entries}
                poolTeams={poolTeams}
                currentUserId={currentUserId}
                drawCompleted={mmPool.draw_completed}
                teamsLinked={mmPool.teams_linked}
              />
            </div>
          )}
        </CardContent>
      </Card>
    )
  }

  if (needsSetup && !isCommissioner) {
    // Non-commissioner view during setup
    const isPreDrawDone = drawDone && !teamsLinked
    return (
      <div className="space-y-6">
        <Card>
          <CardContent className="py-8 text-center">
            <h3 className="text-lg font-semibold mb-2">
              {isPreDrawDone ? 'Position Draw Complete' : 'Pool Setup in Progress'}
            </h3>
            <p className="text-muted-foreground mb-4">
              {isPreDrawDone
                ? 'Positions have been drawn. Waiting for teams to be announced and linked.'
                : 'The commissioner is still setting up this pool.'}
            </p>
            <div className="flex justify-center gap-4">
              <Badge variant="outline">
                {poolTeams.length}/64 Teams
              </Badge>
              <Badge variant="outline">
                {entries.length}/64 Entries
              </Badge>
              {drawDone && (
                <Badge variant="default">Positions Drawn</Badge>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Show position assignments to non-commissioners too */}
        {isPreDrawDone && (
          <TeamDrawDisplay
            entries={entries}
            poolTeams={poolTeams}
            currentUserId={currentUserId}
            drawCompleted={mmPool.draw_completed}
            teamsLinked={mmPool.teams_linked}
          />
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Current round + progress */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Badge variant="default">{currentRound.label}</Badge>
              {currentRoundPending > 0 ? (
                <span className="text-sm text-muted-foreground">
                  {currentRoundPending} game{currentRoundPending !== 1 ? 's' : ''} remaining
                </span>
              ) : (
                <span className="text-sm text-ledger font-medium">Round complete</span>
              )}
            </div>
            <span className="text-sm font-medium">{completedGames}/{totalGames} games</span>
          </div>
          <div className="w-full bg-muted rounded-full h-2">
            <div
              className="bg-primary rounded-full h-2 transition-all"
              style={{ width: totalGames > 0 ? `${(completedGames / totalGames) * 100}%` : '0%' }}
            />
          </div>
        </CardContent>
      </Card>

      {/* Stats bar */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-bold">{aliveCount}</p>
            <p className="text-sm text-muted-foreground">Players Alive</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-bold">{64 - aliveCount}</p>
            <p className="text-sm text-muted-foreground">Eliminated</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-bold">{completedGames}</p>
            <p className="text-sm text-muted-foreground">Games Played</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-bold">{totalGames - completedGames}</p>
            <p className="text-sm text-muted-foreground">Games Remaining</p>
          </CardContent>
        </Card>
      </div>

      {/* Main content tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="bracket">Bracket</TabsTrigger>
          <TabsTrigger value="standings">Standings</TabsTrigger>
          <TabsTrigger value="teams">Teams</TabsTrigger>
        </TabsList>

        <TabsContent value="bracket" className="mt-4">
          <BracketView
            games={games}
            entries={entries}
            poolTeams={poolTeams}
            currentUserId={currentUserId}
          />
        </TabsContent>

        <TabsContent value="standings" className="mt-4">
          <StandingsTable
            entries={entries}
            poolTeams={poolTeams}
            currentUserId={currentUserId}
          />
        </TabsContent>

        <TabsContent value="teams" className="mt-4">
          <TeamDrawDisplay
            entries={entries}
            poolTeams={poolTeams}
            currentUserId={currentUserId}
            drawCompleted={mmPool.draw_completed}
            teamsLinked={mmPool.teams_linked}
          />
        </TabsContent>
      </Tabs>

      {/* Commissioner tools */}
      {isCommissioner && (
        <>
          {/* Next action card */}
          <Card>
            <CardContent className="p-4">
              <p className="text-sm font-medium text-muted-foreground mb-1">Next Action</p>
              {completedGames === totalGames && totalGames > 0 ? (
                <p className="font-semibold text-ledger">Tournament complete!</p>
              ) : currentRoundPending > 0 ? (
                <p className="font-semibold">
                  {currentRoundPending} game{currentRoundPending !== 1 ? 's' : ''} in {currentRound.label} need scores
                </p>
              ) : (
                <p className="font-semibold text-muted-foreground">Waiting for games to be played</p>
              )}
              <div className="mt-2">
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/pools/${poolId}/march-madness/games`}>
                    Enter Scores
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          <CommissionerToolsCard
            mmPoolId={mmPool.id}
            poolId={poolId}
            poolStatus={poolStatus}
            publicSlug={mmPool.public_slug}
            allGamesFinal={completedGames === totalGames && totalGames > 0}
            finalGamesCount={completedGames}
            totalGamesCount={totalGames}
          />
        </>
      )}
    </div>
  )
}
