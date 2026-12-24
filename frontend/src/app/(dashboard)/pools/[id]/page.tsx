/**
 * @fileoverview Pool Detail Page - Main hub for all pool types
 * @route /pools/[id]
 * @auth Requires authentication; membership varies by pool visibility
 * @layout Dashboard layout with header/nav
 *
 * @description
 * Central page for viewing and managing any pool type. Dynamically renders
 * content based on pool type (squares, march_madness, golf).
 *
 * @pool_types
 * - squares: Football squares (single_game or playoffs mode)
 * - march_madness: 64-player blind draw tournament
 * - golf: Golf pool with tier-based picks
 * - nfl_desperation: Weekly all-or-nothing NFL picks (token-link players)
 *
 * @permissions
 * - Super Admin: Full access to all pools
 * - Org Admin: Implicit commissioner on all org pools
 * - Pool Commissioner: Manage pool settings, members
 * - Member: View content, make picks
 * - Pending: Limited view, awaiting approval
 */
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { LocalTime } from '@/components/local-time'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { JoinPoolButton } from '@/components/pools/join-pool-button'
import { SuperAdminJoinPoolButton } from '@/components/pools/super-admin-join-pool-button'
import { SingleGameContent } from '@/components/squares/single-game-content'
import { PlayoffContent } from '@/components/squares/playoff-content'
import { MmPublicUrlCard } from '@/components/march-madness/mm-public-url-card'
import { LinkTeamsButton } from '@/components/march-madness/link-teams-button'
import { DemoSeedButton } from '@/components/march-madness/demo-seed-button'
import { EspnLoadButton } from '@/components/march-madness/espn-load-button'
import { GolfStandingsWrapper } from '@/components/golf/golf-standings-wrapper'
import { getPoolPermissions } from '@/lib/permissions'
import { getPoolBaseData } from '@/lib/data/pool'
import { getSquaresData } from '@/lib/data/squares'
import { getMarchMadnessData } from '@/lib/data/march-madness'
import { getGolfData } from '@/lib/data/golf'
import { getDesperationData } from '@/lib/data/desperation'
import { DesperationContent } from '@/components/desperation/desperation-content'
import { getBowlData } from '@/lib/data/bowl'
import { refreshBowlPoolInBackground } from '@/lib/bowl/background-sync'
import { BowlContent } from '@/components/bowl/bowl-content'
import { GpPublicUrlDisplay } from '@/components/golf/gp-public-url-display'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { PoolStatusStrip } from '@/components/pools/pool-status-strip'
import type { PoolManage } from '@/components/pools/pool-tabs'
import { PoolDetailsCard } from '@/components/pools/pool-details-card'
import { WhoRunsCard } from '@/components/pools/who-runs-card'
import { getPoolPeople } from '@/lib/data/pool-people'
import { playersNeedNoAccount } from '@/lib/pools/pool-people'
import { bowlStep, storedStep } from '@/lib/pools/pool-step'
import { toGridSize } from '@/lib/squares/grid-size'
import { winMoments } from '@/lib/squares/win-moments'
import { bowlView, desperationView, drawView, golfView, squaresView, type StatusView } from '@/lib/pools/status-view'
import { Button } from '@/components/ui/button'

/** Page props with dynamic route parameters */
interface PageProps {
  params: Promise<{ id: string }>
}

/**
 * Pool detail page component (Server Component)
 *
 * @param props.params - Contains the pool id from the URL
 * @returns Dynamic pool page based on pool type
 *
 * @data_fetching
 * - pools: Pool details with org info
 * - pool_memberships: User's membership and role
 * - org_memberships: Org-level permissions
 * - profiles: Super admin status
 * - Type-specific data (sq_pools, mm_pools, bb_entries, etc.)
 */
export default async function PoolDetailPage({ params }: PageProps) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return null
  }

  // Get base pool data (pool record, member counts, game counts)
  const baseData = await getPoolBaseData(supabase, id, user.id)
  if (!baseData) {
    notFound()
  }

  const { pool, pendingMemberCount } = baseData

  // Get user permissions for this pool (runs 3 queries in parallel)
  const {
    profile,
    orgMembership,
    poolMembership,
    isSuperAdmin,
    isOrgAdmin,
    isPoolCommissioner,
    isMember,
    isPending,
  } = await getPoolPermissions(supabase, user.id, id, pool.org_id)

  const isCommissioner = isPoolCommissioner

  // Fetch type-specific data based on pool type
  const squaresResult = pool.type === 'squares'
    ? await getSquaresData(supabase, id) : null
  const mmResult = pool.type === 'march_madness'
    ? await getMarchMadnessData(supabase, id) : null
  const golfResult = pool.type === 'golf'
    ? await getGolfData(supabase, id, pool.status) : null
  const ndResult = pool.type === 'nfl_desperation'
    ? await getDesperationData(supabase, id, { email: user.email ?? null, isCommissioner, isSuperAdmin }) : null
  // Bowl Buster tables are admin-client only: load them for commissioners and nobody else.
  const bowlData = pool.type === 'bowl_buster' && isCommissioner
    ? await getBowlData(id) : null
  // A commissioner's visit keeps the schedule fresh without the Sync button (at most every 15 minutes).
  // A finished pool makes no ESPN call from a page load.
  if (bowlData && pool.status !== 'completed') refreshBowlPoolInBackground(bowlData.bowlPool)
  const bowlPublic = pool.type === 'bowl_buster' && !isCommissioner
    ? (await supabase.from('bowl_pools').select('public_slug, entries_open, lock_at').eq('pool_id', id).maybeSingle()).data
    : null
  const bowlSlug = bowlPublic?.public_slug ?? null
  // Destructure type-specific results
  const sqPoolData = squaresResult?.sqPoolData ?? null
  const sqGamesData = squaresResult?.sqGamesData ?? []
  const sqWinnersData = squaresResult?.sqWinnersData ?? []
  const sqScoreChangesData = squaresResult?.sqScoreChangesData ?? []
  const publicSquares = squaresResult?.publicSquares ?? []

  const mmPoolData = mmResult?.mmPoolData ?? null
  const mmEntriesData = mmResult?.mmEntriesData ?? []
  const mmPoolTeamsData = mmResult?.mmPoolTeamsData ?? []
  const mmGamesData = mmResult?.mmGamesData ?? []

  const gpPoolData = golfResult?.gpPoolData ?? null
  const gpTournamentData = golfResult?.gpTournamentData ?? null
  // Update pool status if golf lazy sync changed it
  if (golfResult?.statusUpdated) {
    pool.status = golfResult.computedStatus
  }

  // Where the pool stands. Everyone sees the step; what it says and offers is for the commissioner.
  const now = new Date()
  const base = { status: pool.status, archived: pool.archived_at !== null }
  const ndPoolData = ndResult?.ndPoolData ?? null
  let view: StatusView | null = null
  if (sqPoolData) {
    view = squaresView({ ...base, numbersLocked: sqPoolData.numbers_locked ?? false, gridSize: toGridSize(sqPoolData.grid_size), named: publicSquares.filter(s => s.participant_name).length, games: sqGamesData }, now)
  } else if (bowlData) {
    view = bowlView({ ...base, ...bowlData }, now)
  } else if (ndResult && ndPoolData) {
    view = desperationView({
      ...base, weeks: ndResult.ndWeeks, players: ndResult.ndEntries.filter(e => e.active).length,
      selfJoin: ndPoolData.self_join_enabled, lateJoin: ndPoolData.allow_midseason_join,
      seasonWeek: ndPoolData.grand_prize_week, playoffWeek: ndPoolData.playoff_week,
    }, now)
  } else if (mmPoolData) {
    view = drawView({
      ...base, entries: mmEntriesData.length, teams: mmPoolTeamsData.length, games: mmGamesData,
      drawCompleted: mmPoolData.draw_completed, teamsLinked: mmPoolData.teams_linked,
    })
  } else if (gpPoolData) {
    view = golfView({ ...base, poolId: id, lockAt: gpPoolData.picks_lock_at, lastRoundScored: gpTournamentData?.status === 'completed' })
  }
  const step = view?.step ?? (bowlPublic ? bowlStep(bowlPublic, pool.status, now) : storedStep(pool.status))
  const typeId = sqPoolData?.id ?? bowlData?.bowlPool.id ?? ndPoolData?.id ?? mmPoolData?.id ?? gpPoolData?.id

  // Players of these pools have no account: what they need is the share link, and commissioners are on the Settings tab
  const noAccounts = playersNeedNoAccount(pool.type)

  const header = (
    <div className="flex flex-col gap-5">
      {/* Top section - pool info and role badge */}
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
            {pool.type === 'squares' ? 'Squares' : pool.type === 'march_madness' ? 'March Madness blind draw' : pool.type === 'golf' ? 'Golf pool' : pool.type === 'nfl_desperation' ? 'NFL Desperation' : pool.type === 'bowl_buster' ? 'Bowl Buster' : pool.type}
            {pool.season_label && ` · ${pool.season_label}`}
          </p>
          <h1 className="mt-1 font-display text-4xl leading-[0.95] break-words sm:text-5xl">{pool.name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">
            {pool.archived_at && (
              <Badge variant="outline" className="shrink-0 border-field text-ink-muted">
                Archived
              </Badge>
            )}
            {isCommissioner && (
              <Badge variant="secondary" className="shrink-0">
                Commissioner
              </Badge>
            )}
            {isPending && (
              <Badge variant="outline" className="shrink-0 border-dashed border-field text-ink-muted">
                Pending Approval
              </Badge>
            )}
          </div>
        </div>

        {/* Action buttons - right side on desktop, below on mobile */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isCommissioner && !noAccounts && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/pools/${id}/members`}>
                Manage members
                {(pendingMemberCount ?? 0) > 0 && (
                  <span className="ml-1.5 inline-flex size-5 items-center justify-center rounded-full bg-ink text-xs font-bold text-paper" aria-label={`${pendingMemberCount} pending`}>
                    {pendingMemberCount}
                  </span>
                )}
              </Link>
            </Button>
          )}
          {/* Super admin not yet a member - show special join button */}
          {isSuperAdmin && !poolMembership && (
            <SuperAdminJoinPoolButton
              poolId={id}
              orgId={pool.org_id}
              hasOrgMembership={!!orgMembership}
            />
          )}
          {/* Regular users can request to join, where joining is how a player gets in */}
          {!noAccounts && !isSuperAdmin && !isMember && !isPending && !isCommissioner && <JoinPoolButton poolId={id} />}
        </div>
      </div>
      <PoolStatusStrip step={step} manage={isCommissioner && view && typeId ? { view, target: { poolId: id, poolType: pool.type, typeId } } : undefined} />
    </div>
  )

  const details = isCommissioner
    ? <PoolDetailsCard key="details" pool={{ id, name: pool.name }} orgName={pool.organizations?.name ?? null} canMove={isSuperAdmin} />
    : null

  // The three types with tabs, for a commissioner
  let manage: PoolManage | null = null
  if (isCommissioner && (sqPoolData || bowlData || ndPoolData)) {
    const people = await getPoolPeople(supabase, pool, { id: user.id, isOrgAdmin, isSuperAdmin })
    manage = { header, step, asked: people?.asked.length ?? 0, details, whoRuns: <WhoRunsCard key="who-runs" poolId={id} orgId={pool.org_id} viewerId={user.id} people={people} /> }
  }

  return (
    <div>
      <Breadcrumb className="mb-4">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/orgs">Organizations</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href={`/orgs/${pool.org_id}`}>{pool.organizations?.name}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{pool.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      {/* A commissioner's Squares, Bowl Buster or Desperation page draws the header itself, with the tabs under it */}
      {!manage && (
        <Card className="mb-6">
          <CardContent className="p-4 sm:p-6">{header}</CardContent>
        </Card>
      )}

      {/* Main Content - Conditional based on pool type */}
      {/* Squares - Single Game Mode */}
      {pool.type === 'squares' && sqPoolData && sqPoolData.mode === 'single_game' ? (
        <SingleGameContent
          sqPoolId={sqPoolData.id}
          publicSlug={sqPoolData.public_slug}
          numbersLocked={sqPoolData.numbers_locked ?? false}
          reverseScoring={sqPoolData.reverse_scoring ?? false}
          rowNumbers={sqPoolData.row_numbers}
          colNumbers={sqPoolData.col_numbers}
          gridSize={toGridSize(sqPoolData.grid_size)}
          mode={sqPoolData.mode}
          scoringMode={sqPoolData.scoring_mode}
          winMoments={winMoments(sqPoolData)}
          poolStatus={pool.status}
          squares={publicSquares}
          games={sqGamesData}
          winners={sqWinnersData}
          scoreChanges={sqScoreChangesData}
          manage={manage}
          isSuperAdmin={isSuperAdmin}
        />
      ) : pool.type === 'squares' && sqPoolData ? (
        /* Squares - Full Playoffs Mode */
        <PlayoffContent
          sqPoolId={sqPoolData.id}
          poolId={pool.id}
          publicSlug={sqPoolData.public_slug}
          numbersLocked={sqPoolData.numbers_locked ?? false}
          reverseScoring={sqPoolData.reverse_scoring ?? false}
          rowNumbers={sqPoolData.row_numbers}
          colNumbers={sqPoolData.col_numbers}
          gridSize={toGridSize(sqPoolData.grid_size)}
          mode={sqPoolData.mode}
          eventType={sqPoolData.event_type ?? 'nfl_playoffs'}
          poolStatus={pool.status}
          squares={publicSquares}
          games={sqGamesData}
          winners={sqWinnersData}
          manage={manage}
          isSuperAdmin={isSuperAdmin}
        />
      ) : pool.type === 'squares' && !sqPoolData ? (
        <Card>
          <CardContent className="py-8 text-center">
            <h2 className="text-lg font-semibold text-foreground mb-2">Pool Not Configured</h2>
            <p className="text-muted-foreground">
              This squares pool hasn&apos;t been set up yet.
            </p>
          </CardContent>
        </Card>
      ) : pool.type === 'march_madness' && mmPoolData ? (
        /* March Madness Blind Draw Content */
        <div className="space-y-6">
        {/* Full-width Public URL Card for Commissioners */}
        {isCommissioner && (
          <MmPublicUrlCard
            mmPoolId={mmPoolData.id}
            publicSlug={mmPoolData.public_slug ?? null}
          />
        )}
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Left Column - Main Content */}
          <div className="lg:col-span-2 space-y-6">
            {/* Tournament Status Card */}
            <Card>
              <CardHeader>
                <CardTitle>March Madness Blind Draw {mmPoolData.tournament_year}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {/* Entry Status */}
                  <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                    <div>
                      <p className="text-sm font-medium">Entries</p>
                      <p className="text-2xl font-bold">{mmEntriesData.length} / 64</p>
                    </div>
                    <Badge variant={mmEntriesData.length === 64 ? 'default' : 'outline'}>
                      {mmEntriesData.length === 64 ? 'Full' : 'Open'}
                    </Badge>
                  </div>

                  {/* Draw Status */}
                  <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                    <div>
                      <p className="text-sm font-medium">Draw Status</p>
                      <p className="text-sm text-muted-foreground">
                        {mmPoolData.draw_completed && mmPoolData.teams_linked
                          ? <>Completed {mmPoolData.draw_completed_at && <LocalTime at={mmPoolData.draw_completed_at} as="date" />}</>
                          : mmPoolData.draw_completed
                            ? 'Positions drawn, awaiting team linking'
                            : 'Not yet drawn'}
                      </p>
                    </div>
                    <Badge variant={mmPoolData.teams_linked ? 'default' : mmPoolData.draw_completed ? 'outline' : 'secondary'}
                      className={mmPoolData.draw_completed && !mmPoolData.teams_linked ? 'border-amber-500 text-amber-600' : ''}
                    >
                      {mmPoolData.teams_linked ? 'Complete' : mmPoolData.draw_completed ? 'Positions Drawn' : 'Pending'}
                    </Badge>
                  </div>

                  {/* Teams Loaded Status */}
                  <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                    <div>
                      <p className="text-sm font-medium">Teams Loaded</p>
                      <p className="text-sm text-muted-foreground">
                        {mmPoolTeamsData.length} of 64 teams
                      </p>
                    </div>
                    <Badge variant={mmPoolTeamsData.length === 64 ? 'default' : 'secondary'}>
                      {mmPoolTeamsData.length === 64 ? 'Ready' : 'Incomplete'}
                    </Badge>
                  </div>

                  {/* Action Buttons */}
                  <div className="pt-4 space-y-2">
                    <Button className="w-full" asChild>
                      <Link href={`/pools/${id}/march-madness`}>
                        View Bracket & Standings
                      </Link>
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Quick Stats - only show when teams linked (games exist) */}
            {mmPoolData.teams_linked && (
              <Card>
                <CardHeader>
                  <CardTitle>Tournament Progress</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="text-center p-3 bg-muted/50 rounded-lg">
                      <p className="text-2xl font-bold">
                        {mmEntriesData.filter(e => !e.eliminated).length}
                      </p>
                      <p className="text-sm text-muted-foreground">Players Remaining</p>
                    </div>
                    <div className="text-center p-3 bg-muted/50 rounded-lg">
                      <p className="text-2xl font-bold">
                        {mmGamesData.filter(g => g.status === 'final').length}
                      </p>
                      <p className="text-sm text-muted-foreground">Games Completed</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>

          {/* Right Column - Pool Info & Commissioner Tools */}
          <div className="space-y-6">
            {/* Commissioner Tools */}
            {isCommissioner && (
              <Card>
                <CardHeader>
                  <CardTitle>Commissioner Tools</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Button variant="outline" className="w-full" asChild>
                    <Link href={`/pools/${id}/march-madness/setup`}>
                      Setup Teams
                    </Link>
                  </Button>
                  <Button variant="outline" className="w-full" asChild>
                    <Link href={`/pools/${id}/march-madness/entries`}>
                      Manage Entries
                    </Link>
                  </Button>
                  {/* ESPN Load Teams: show when draw done, no teams loaded yet */}
                  {mmPoolData.draw_completed && !mmPoolData.teams_linked && mmPoolTeamsData.length === 0 && (
                    <EspnLoadButton
                      mmPoolId={mmPoolData.id}
                      poolId={id}
                      variant="load_teams"
                      className="w-full"
                    />
                  )}
                  {/* Link Teams button: show when pre-draw done, teams loaded, not yet linked */}
                  {mmPoolData.draw_completed && !mmPoolData.teams_linked && mmPoolTeamsData.length === 64 && (
                    <LinkTeamsButton
                      mmPoolId={mmPoolData.id}
                      poolId={id}
                      teamCount={mmPoolTeamsData.length}
                      teamsLinked={mmPoolData.teams_linked}
                      className="w-full"
                    />
                  )}
                  {mmPoolData.teams_linked && (
                    <>
                      <Button variant="outline" className="w-full" asChild>
                        <Link href={`/pools/${id}/march-madness/games`}>
                          Enter Scores
                        </Link>
                      </Button>
                      <EspnLoadButton
                        mmPoolId={mmPoolData.id}
                        poolId={id}
                        variant="sync_games"
                        className="w-full"
                      />
                    </>
                  )}
                  {/* Super admin: seed mock teams for testing */}
                  {isSuperAdmin && mmPoolTeamsData.length < 64 && (
                    <DemoSeedButton mmPoolId={mmPoolData.id} variant="teams" className="w-full" />
                  )}
                </CardContent>
              </Card>
            )}

            {/* Pool Rules */}
            <Card>
              <CardHeader>
                <CardTitle>Pool Rules</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 text-sm text-muted-foreground">
                  <p><strong className="text-foreground">Advancement:</strong> Based on covering the spread, not just winning</p>
                  <p><strong className="text-foreground">Team Inheritance:</strong> Advancing player takes the winning team</p>
                  <p><strong className="text-foreground">Push Rule:</strong> {mmPoolData.push_rule === 'higher_seed_advances' ? 'Higher seed advances on push' : mmPoolData.push_rule === 'favorite_advances' ? 'Favorite advances on push' : mmPoolData.push_rule === 'underdog_advances' ? 'Underdog advances on push' : 'Coin flip on push'}</p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
        </div>
      ) : pool.type === 'march_madness' && !mmPoolData ? (
        <Card>
          <CardContent className="py-8 text-center">
            <h2 className="text-lg font-semibold text-foreground mb-2">Pool Not Configured</h2>
            <p className="text-muted-foreground">
              This March Madness pool hasn&apos;t been set up yet.
            </p>
          </CardContent>
        </Card>
      ) : pool.type === 'nfl_desperation' && ndResult?.ndPoolData ? (
        <DesperationContent
          ndPool={ndResult.ndPoolData}
          weeks={ndResult.ndWeeks}
          currentWeek={ndResult.ndCurrentWeek}
          currentGames={ndResult.ndCurrentGames}
          entries={ndResult.ndEntries}
          seasonTotals={ndResult.ndSeasonTotals}
          finish={ndResult.ndFinish}
          viewerEmail={user?.email ?? null}
          manage={manage}
        />
      ) : pool.type === 'nfl_desperation' ? (
        <Card>
          <CardContent className="py-8 text-center">
            <h2 className="text-lg font-semibold text-foreground mb-2">Pool Not Configured</h2>
            <p className="text-muted-foreground">
              This NFL Desperation pool hasn&apos;t been set up yet.
            </p>
          </CardContent>
        </Card>
      ) : pool.type === 'bowl_buster' && isCommissioner ? (
        bowlData && manage ? (
          <BowlContent data={bowlData} blockers={view?.blockers ?? []} manage={manage} />
        ) : (
          <Card>
            <CardContent className="py-8 text-center">
              <h2 className="text-lg font-semibold text-foreground mb-2">Pool Not Configured</h2>
              <p className="text-muted-foreground">
                This Bowl Buster pool hasn&apos;t been set up yet.
              </p>
            </CardContent>
          </Card>
        )
      ) : pool.type === 'bowl_buster' ? (
        <Card>
          <CardContent className="py-8 text-center">
            <h2 className="text-lg font-semibold text-foreground mb-2">Managed by the commissioner</h2>
            <p className="text-muted-foreground">
              This pool is run by its commissioner.
              {bowlSlug && (
                <> Fill out your sheet at <Link href={`/bowls/${bowlSlug}`} className="font-semibold text-ledger underline underline-offset-4">/bowls/{bowlSlug}</Link>.</>
              )}
            </p>
          </CardContent>
        </Card>
      ) : pool.type === 'golf' ? (
        /* Golf Pool */
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-6">
            {/* Tournament Info / Setup */}
            {gpPoolData && !gpPoolData.tournament_id && isCommissioner ? (
              <Card>
                <CardHeader>
                  <CardTitle>Tournament Setup</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-muted-foreground mb-4">
                    Select a tournament and configure tiers to get started.
                  </p>
                  <div className="space-y-2">
                    <Button variant="outline" className="w-full" asChild>
                      <Link href={`/pools/${id}/golf/setup`}>
                        Tournament Setup
                      </Link>
                    </Button>
                    <Button variant="outline" className="w-full" asChild>
                      <Link href={`/pools/${id}/golf/tiers`}>
                        Configure Tiers
                      </Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : gpPoolData && !gpPoolData.tournament_id ? (
              <Card>
                <CardContent className="py-8 text-center">
                  <h2 className="text-lg font-semibold text-foreground mb-2">Pool Not Active</h2>
                  <p className="text-muted-foreground">
                    This pool is still being set up. Check back soon!
                  </p>
                </CardContent>
              </Card>
            ) : gpPoolData && gpTournamentData ? (
              <Card>
                <CardHeader>
                  <CardTitle>{gpTournamentData.name}</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-2 mb-4">
                    <Badge variant={
                      gpTournamentData.status === 'in_progress' ? 'default' :
                      gpTournamentData.status === 'completed' ? 'secondary' :
                      'outline'
                    }>
                      {gpTournamentData.status === 'in_progress' ? 'In Progress' :
                       gpTournamentData.status === 'completed' ? 'Completed' : 'Upcoming'}
                    </Badge>
                    {gpPoolData.demo_mode && (
                      <Badge variant="outline" className="border-amber-500 text-amber-600">
                        Demo Mode
                      </Badge>
                    )}
                  </div>
                  {gpTournamentData.start_date && (
                    <p className="text-sm text-muted-foreground mb-4">
                      {new Date(gpTournamentData.start_date).toLocaleDateString('en-US', {
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric'
                      })}
                      {gpTournamentData.end_date && ` - ${new Date(gpTournamentData.end_date).toLocaleDateString('en-US', {
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric'
                      })}`}
                    </p>
                  )}
                  <p className="text-muted-foreground mb-4">
                    Pick 6 golfers with at least {gpPoolData.min_tier_points} tier points. Best 4 of 6 scores count.
                  </p>
                  {(isMember || isCommissioner) && (
                    <Button asChild>
                      <Link href={`/pools/${id}/golf/picks`}>
                        Make Picks
                      </Link>
                    </Button>
                  )}
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardContent className="py-8 text-center">
                  <h2 className="text-lg font-semibold text-foreground mb-2">Pool Not Configured</h2>
                  <p className="text-muted-foreground">
                    This Golf pool hasn&apos;t been set up yet.
                  </p>
                </CardContent>
              </Card>
            )}

            {/* Golf Standings */}
            {gpPoolData && gpTournamentData && (isMember || isCommissioner) && (
              <GolfStandingsWrapper
                poolId={id}
                currentUserId={user.id}
                tournamentStatus={
                  gpTournamentData.status === 'in_progress' ? 'in_progress' :
                  gpTournamentData.status === 'completed' ? 'completed' : 'upcoming'
                }
              />
            )}
          </div>

          {/* Right Column - Pool Info */}
          <div className="space-y-6">
            {/* Commissioner Tools */}
            {isCommissioner && gpPoolData && (
              <Card>
                <CardHeader>
                  <CardTitle>Commissioner Tools</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Button variant="outline" className="w-full" asChild>
                    <Link href={`/pools/${id}/golf/setup`}>
                      Tournament Setup
                    </Link>
                  </Button>
                  <Button variant="outline" className="w-full" asChild>
                    <Link href={`/pools/${id}/golf/tiers`}>
                      Configure Tiers
                    </Link>
                  </Button>
                  <Button variant="outline" className="w-full" asChild>
                    <Link href={`/pools/${id}/golf/entries`}>
                      Manage Entries
                    </Link>
                  </Button>
                  <Button variant="outline" className="w-full" asChild>
                    <Link href={`/pools/${id}/golf/scores`}>
                      Enter Scores
                    </Link>
                  </Button>

                  {/* Public URL - shown when public entries are live */}
                  {gpPoolData.public_entries_enabled && gpPoolData.public_slug && (
                    <GpPublicUrlDisplay publicSlug={gpPoolData.public_slug} />
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      ) : (
        <Card>
          <CardContent className="py-8 text-center">
            <h2 className="text-lg font-semibold text-foreground mb-2">Pool Type Not Available</h2>
            <p className="text-muted-foreground">
              This pool type is no longer supported.
            </p>
          </CardContent>
        </Card>
      )}

      {/* The blind draw and golf have no Settings tab */}
      {!manage && details && <div className="mt-6">{details}</div>}
    </div>
  )
}
