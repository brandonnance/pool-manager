/**
 * @fileoverview Public March Madness Pool View Page
 * @route /view/mm/[slug]
 * @auth Public (no authentication required)
 *
 * @description
 * Public-facing view for March Madness blind draw pools. Allows anyone with
 * the link to view the bracket, standings, and team assignments without
 * logging in. Uses anonymous Supabase client for data access.
 *
 * @features
 * - View tournament bracket with all games
 * - View standings showing who's still alive
 * - View team/entry assignments (who has which team)
 * - Stats bar (alive count, eliminated, games played/remaining)
 * - Setup status indicator (shows progress if not ready)
 *
 * @url_params
 * - slug: The public_slug from mm_pools (e.g., 'abc123')
 *
 * @components
 * - BracketView: Full tournament bracket visualization
 * - StandingsTable: Ranked list of entries by status
 * - TeamDrawDisplay: Shows which entry has which team
 */
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { BracketView } from '@/components/march-madness/bracket-view'
import { StandingsTable } from '@/components/march-madness/standings-table'
import { TeamDrawDisplay } from '@/components/march-madness/team-draw-display'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PublicShell } from '@/components/brand/public-shell'
import { Stamp } from '@/components/brand/stamp'
import { BRAND_NAME } from '@/components/brand/wordmark'
import { shareMetadata } from '@/lib/share-metadata'
import type { MmGame, MmEntry, MmPoolTeam } from '@/components/march-madness/game-card'

/** Page props with dynamic route parameters */
interface PageProps {
  params: Promise<{ slug: string }>
}

/**
 * Creates an anonymous Supabase client for public data access
 * Uses the anon key which has limited permissions via RLS policies
 *
 * @returns Supabase client configured for anonymous access
 */
function createAnonClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
}

/**
 * Public March Madness pool view page component (Server Component)
 *
 * @param props.params - Contains the slug for pool lookup
 * @returns Full-page layout with bracket, standings, and team tabs
 *
 * @data_fetching
 * - mm_pools: Fetched by public_slug
 * - pools: Parent pool name and status
 * - mm_entries: All entries with elimination status
 * - mm_pool_teams: All teams with bb_teams names
 * - mm_games: All tournament games
 */
/** Link preview for group texts: the pool's own name, not the app's. */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const supabase = createAnonClient()
  const { data: mmPool } = await supabase.from('mm_pools').select('pool_id').eq('public_slug', slug).maybeSingle()
  if (!mmPool) return { title: BRAND_NAME }
  const { data: pool } = await supabase.from('pools').select('name').eq('id', mmPool.pool_id).maybeSingle()
  const name = pool?.name ?? 'March Madness'
  return shareMetadata({
    title: name,
    description: `The ${name} bracket: who's alive, who's out, and who's holding what.`,
    shareDescription: "Who's alive, who's out, and who's holding what.",
  })
}

export default async function PublicMarchMadnessPage({ params }: PageProps) {
  const { slug } = await params
  const supabase = createAnonClient()

  // Look up mm_pool by public_slug
  const { data: mmPool } = await supabase
    .from('mm_pools')
    .select(`
      id,
      pool_id,
      tournament_year,
      draw_completed,
      teams_linked,
      public_slug
    `)
    .eq('public_slug', slug)
    .single()

  if (!mmPool) {
    notFound()
  }

  // Get pool name
  const { data: pool } = await supabase
    .from('pools')
    .select('id, name, status')
    .eq('id', mmPool.pool_id)
    .single()

  if (!pool) {
    notFound()
  }

  // Get entries (public data only)
  const { data: entriesData } = await supabase
    .from('mm_entries')
    .select('id, mm_pool_id, user_id, current_team_id, original_team_id, eliminated, eliminated_round, display_name, total_payout, assigned_region, assigned_seed')
    .eq('mm_pool_id', mmPool.id)

  // Get pool teams
  const { data: poolTeamsData } = await supabase
    .from('mm_pool_teams')
    .select('id, mm_pool_id, team_id, seed, region, eliminated, eliminated_round, bb_teams (id, name, abbrev)')
    .eq('mm_pool_id', mmPool.id)
    .order('region')
    .order('seed')

  // Get games
  const { data: gamesData } = await supabase
    .from('mm_games')
    .select('*')
    .eq('mm_pool_id', mmPool.id)
    .order('round')
    .order('game_number')

  const entries: MmEntry[] = (entriesData ?? []).map(e => ({
    ...e,
    total_payout: Number(e.total_payout) || 0,
    assigned_region: e.assigned_region ?? null,
    assigned_seed: e.assigned_seed ?? null,
  }))

  const poolTeams: MmPoolTeam[] = (poolTeamsData ?? []).map(t => ({
    ...t,
    bb_teams: t.bb_teams as MmPoolTeam['bb_teams'],
  }))

  const games: MmGame[] = (gamesData ?? []).map(g => ({
    id: g.id,
    mm_pool_id: g.mm_pool_id,
    round: g.round,
    region: g.region,
    game_number: g.game_number,
    higher_seed_team_id: g.higher_seed_team_id,
    lower_seed_team_id: g.lower_seed_team_id,
    spread: g.spread ? Number(g.spread) : null,
    higher_seed_score: g.higher_seed_score,
    lower_seed_score: g.lower_seed_score,
    status: g.status,
    winning_team_id: g.winning_team_id,
    spread_covering_team_id: g.spread_covering_team_id,
    higher_seed_entry_id: g.higher_seed_entry_id,
    lower_seed_entry_id: g.lower_seed_entry_id,
    advancing_entry_id: g.advancing_entry_id,
    scheduled_time: g.scheduled_time,
  }))

  // Calculate stats
  const aliveCount = entries.filter(e => !e.eliminated).length
  const completedGames = games.filter(g => g.status === 'final').length
  const totalGames = games.length

  // Check setup status
  const teamsReady = poolTeams.length === 64
  const drawReady = mmPool.draw_completed
  const teamsLinked = mmPool.teams_linked
  const isPreDrawDone = drawReady && !teamsLinked
  const needsSetup = !drawReady || !teamsLinked

  // Once every game is final, the last entry standing is the champion
  const isComplete = totalGames > 0 && completedGames === totalGames
  const champion = isComplete ? entries.find(e => !e.eliminated) ?? null : null
  const championTeam = champion
    ? poolTeams.find(t => t.id === champion.current_team_id)?.bb_teams?.name ?? null
    : null

  return (
    <PublicShell
      kicker={`March Madness ${mmPool.tournament_year} · 64-player blind draw`}
      title={pool.name}
      width="xl"
      aside={
        teamsLinked ? (
          isComplete ? <Stamp>Final</Stamp> : <Badge variant="secondary">Draw complete</Badge>
        ) : isPreDrawDone ? (
          <Badge variant="outline">Positions drawn</Badge>
        ) : (
          <Badge variant="outline" className="border-dashed border-field text-ink-muted">Setup in progress</Badge>
        )
      }
    >
        {/* Setup in progress or pre-draw view */}
        {needsSetup ? (
          isPreDrawDone ? (
          <>
            <Card>
              <CardContent className="py-6 text-center">
                <h3 className="text-lg font-bold mb-2">Positions are drawn</h3>
                <p className="text-muted-foreground mb-4">
                  Bracket positions have been drawn. Waiting for tournament teams to be announced and linked.
                </p>
                <div className="flex justify-center gap-4">
                  <Badge variant="outline">
                    {poolTeams.length}/64 Teams Loaded
                  </Badge>
                  <Badge variant="default">
                    64/64 Entries
                  </Badge>
                </div>
              </CardContent>
            </Card>
            <TeamDrawDisplay
              entries={entries}
              poolTeams={poolTeams}
              currentUserId={null}
              drawCompleted={mmPool.draw_completed}
              teamsLinked={false}
            />
          </>
          ) : (
          <Card>
            <CardContent className="py-8 text-center">
              <h3 className="text-lg font-bold mb-2">Pool setup in progress</h3>
              <p className="text-muted-foreground mb-4">
                The commissioner is still setting up this pool.
              </p>
              <div className="flex justify-center gap-4">
                <Badge variant="outline">
                  {poolTeams.length}/64 Teams
                </Badge>
                <Badge variant="outline">
                  {entries.length}/64 Entries
                </Badge>
              </div>
            </CardContent>
          </Card>
          )
        ) : (
          <>
            {champion ? (
              <section aria-label="Champion" className="rounded-md border border-rule bg-paper px-5 py-6 shadow-sheet sm:px-8">
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">Champion</p>
                <p className="mt-2 font-display text-[clamp(2.75rem,11vw,5rem)] leading-[0.9]">
                  <span className="hl-swipe hl-green">{champion.display_name || 'Unclaimed'}</span>
                </p>
                {championTeam && (
                  <p className="mt-3 text-ink-muted">
                    Last one standing, holding <span className="font-semibold text-ink">{championTeam}</span>
                  </p>
                )}
              </section>
            ) : (
              <p className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-b border-rule pb-3 text-sm text-ink-muted">
                <span><span className="numeral text-3xl text-ink">{aliveCount}</span> of 64 still alive</span>
                <span><span className="numeral text-3xl text-ink">{completedGames}</span> of {totalGames} games played</span>
              </p>
            )}

            {/* Main content tabs */}
            <Tabs defaultValue="bracket">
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
                  currentUserId={null}
                />
              </TabsContent>

              <TabsContent value="standings" className="mt-4">
                <StandingsTable
                  entries={entries}
                  poolTeams={poolTeams}
                  currentUserId={null}
                />
              </TabsContent>

              <TabsContent value="teams" className="mt-4">
                <TeamDrawDisplay
                  entries={entries}
                  poolTeams={poolTeams}
                  currentUserId={null}
                  drawCompleted={mmPool.draw_completed}
                  teamsLinked={mmPool.teams_linked}
                />
              </TabsContent>
            </Tabs>
          </>
        )}
    </PublicShell>
  )
}
