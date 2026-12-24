/**
 * @fileoverview Public squares grid view page
 * @route /view/[slug]
 * @auth Public (no authentication required)
 * @layout Standalone (custom header/footer)
 *
 * @description
 * Public view for squares pools (single game, NFL playoffs, March Madness, college postseason).
 * Allows anyone with the slug to view the grid, games, and winners
 * without needing an account. Uses realtime subscriptions for live updates.
 *
 * @features
 * - Anonymous access via public_slug
 * - Realtime grid updates (squares claimed)
 * - Realtime game/score updates
 * - Winner highlighting with round-based colors
 * - Support for multiple scoring modes (full_playoff, single_game, quarter, score_change)
 * - Reverse scoring visualization
 * - Status badges (Numbers Locked, Collecting Squares)
 *
 * @components
 * - PublicRealtimeGrid: Realtime squares grid with winner highlighting
 * - PublicRealtimeGames: Realtime games list with scores and winners
 *
 * @data_fetching
 * - sq_pools: Pool settings by public_slug
 * - pools: Pool name and status
 * - sq_squares: Grid squares with participant names
 * - sq_games: Games with scores (if numbers locked)
 * - sq_winners: Winner records for highlighting
 * - sq_score_changes: Score change history (for score_change mode)
 */
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { PublicRealtimeGrid } from '@/components/squares/public-realtime-grid'
import { PublicRealtimeGames } from '@/components/squares/public-realtime-games'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { PublicShell } from '@/components/brand/public-shell'
import { Stamp } from '@/components/brand/stamp'
import { BRAND_NAME } from '@/components/brand/wordmark'
import { shareMetadata } from '@/lib/share-metadata'
import { squaresFormatLabel } from '@/lib/squares/labels'
import { isBowlSeason, refreshesScoresOnView } from '@/lib/squares/event-types'
import { isIncluded, postseasonKind } from '@/lib/squares/bowl-season'
import { toGridSize } from '@/lib/squares/grid-size'
import { countsEveryScore, winMoments } from '@/lib/squares/win-moments'
import { refreshBowlSeasonScoresSafely } from '@/lib/squares/refresh-scores'
import { createAdminClient } from '@/lib/supabase/admin'

interface PageProps {
  params: Promise<{ slug: string }>
}

/**
 * Create an anonymous Supabase client for public access
 * Uses anon key which respects RLS policies for public tables
 */
function createAnonClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
}

/**
 * Every sq_games column the page and its live components show (the games list,
 * the bowl-season list, the grid's live squares). Named, never `*`: anon may one
 * day select only some columns, and PostgREST refuses `*` then.
 */
const PUBLIC_GAME_COLUMNS = `
  id, game_name, home_team, away_team, home_score, away_score,
  halftime_home_score, halftime_away_score, q1_home_score, q1_away_score, q3_home_score, q3_away_score,
  status, round, current_period, current_clock, pays_halftime, display_order, game_time, included
`

/** Link preview for group texts: the pool's own name, not the app's. */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const supabase = createAnonClient()
  const { data: sqPool } = await supabase.from('sq_pools').select('pool_id').eq('public_slug', slug).maybeSingle()
  if (!sqPool) return { title: BRAND_NAME }
  const { data: pool } = await supabase.from('pools').select('name').eq('id', sqPool.pool_id).maybeSingle()
  const name = pool?.name ?? 'Squares'
  return shareMetadata({
    title: name,
    description: `The ${name} squares sheet: find your squares and see every winner.`,
    shareDescription: 'Find your squares and see every winner.',
  })
}

export default async function PublicViewPage({ params }: PageProps) {
  const { slug } = await params
  const supabase = createAnonClient()

  // Look up pool by public_slug
  const { data: sqPool } = await supabase
    .from('sq_pools')
    .select(`
      id,
      pool_id,
      public_slug,
      numbers_locked,
      row_numbers,
      col_numbers,
      grid_size,
      mode,
      scoring_mode,
      win_moments,
      reverse_scoring,
      event_type
    `)
    .eq('public_slug', slug)
    .single()

  if (!sqPool) {
    notFound()
  }

  // Get pool name
  const { data: pool } = await supabase
    .from('pools')
    .select('id, name, status')
    .eq('id', sqPool.pool_id)
    .single()

  if (!pool) {
    notFound()
  }

  // Get squares - exclude verified column for public view
  const { data: squaresData } = await supabase
    .from('sq_squares')
    .select('id, row_index, col_index, participant_name')
    .eq('sq_pool_id', sqPool.id)

  const squares = squaresData ?? []

  // Get games if numbers are locked
  let games: Array<{
    id: string
    game_name: string
    home_team: string
    away_team: string
    home_score: number | null
    away_score: number | null
    halftime_home_score: number | null
    halftime_away_score: number | null
    q1_home_score: number | null
    q1_away_score: number | null
    q3_home_score: number | null
    q3_away_score: number | null
    status: string | null
    round: string
    current_period: number | null
    current_clock: string | null
    pays_halftime: boolean | null
    display_order: number | null
    game_time: string | null
    included?: boolean | null
  }> = []
  let winners: Array<{
    id: string
    square_id: string | null
    win_type: string
    payout: number | null
    winner_name: string | null
    sq_game_id: string
  }> = []
  let scoreChanges: Array<{
    id: string
    home_score: number
    away_score: number
    change_order: number
    sq_game_id: string | null
    quarter_marker?: string[] | null
  }> = []

  const bowlSeason = isBowlSeason(sqPool.event_type)

  // College Football, NFL playoffs and March Madness: scores come from ESPN when
  // anyone views the pool. Throttled on the server (one ESPN call a minute per
  // pool at most) and never fails the page. Single-game pools are scored by hand,
  // and a completed pool is done. The open page keeps asking only under the same test.
  const refreshesScores = refreshesScoresOnView(sqPool, pool.status)
  if (refreshesScores) {
    try {
      await refreshBowlSeasonScoresSafely(createAdminClient(), sqPool.id)
    } catch (error) {
      // No service key in this environment: show the scores already saved
      console.error('Squares public page: score refresh unavailable', error)
    }
  }

  // Games show once numbers are locked; a bowl-season pool shows its schedule before that too
  if (sqPool.numbers_locked || bowlSeason) {
    // Fetch games
    const { data: gamesData } = await supabase
      .from('sq_games')
      .select(PUBLIC_GAME_COLUMNS)
      .eq('sq_pool_id', sqPool.id)
      .order('display_order')

    // A game the commissioner left out is not part of the pool
    games = (gamesData ?? []).filter(isIncluded)

    // Fetch winners
    if (games.length > 0) {
      const gameIds = games.map((g) => g.id)
      const { data: winnersData } = await supabase
        .from('sq_winners')
        .select('id, sq_game_id, square_id, win_type, payout, winner_name')
        .in('sq_game_id', gameIds)

      winners = winnersData ?? []

      // Fetch score changes for score_change and hybrid modes
      if (countsEveryScore(sqPool.scoring_mode)) {
        const { data: scoreChangesData } = await supabase
          .from('sq_score_changes')
          .select('id, sq_game_id, home_score, away_score, change_order, quarter_marker')
          .in('sq_game_id', gameIds)
          .order('change_order', { ascending: false })

        scoreChanges = scoreChangesData ?? []
      }
    }
  }

  // Winning-square highlighting is computed client-side in PublicRealtimeGrid
  // (lib/squares buildWinningRoundsMap) so it can update live as winners change.

  // Get team labels - only use team names for single game mode
  // For playoff mode, teams change per game so use generic labels
  const firstGame = games[0] ?? null
  const isSingleGame = sqPool.mode === 'single_game'
  const homeTeamLabel = isSingleGame && firstGame?.home_team ? firstGame.home_team : 'Home'
  const awayTeamLabel = isSingleGame && firstGame?.away_team ? firstGame.away_team : 'Away'

  // A college pool is named for the games that count in it: playoff only reads as a
  // College Football Playoff pool, any bowl as bowl season, none yet as neither
  const collegeKind = bowlSeason ? postseasonKind(games) : null
  const coveredGames =
    collegeKind === 'playoff' ? 'every College Football Playoff game' : 'every bowl game and every playoff game'

  // Determine legend mode based on pool settings
  // Both score_change and quarter modes use the same color scheme
  const legendMode = sqPool.mode === 'single_game'
    ? 'score_change'
    : sqPool.event_type === 'march_madness'
      ? 'march_madness'
      : bowlSeason
        ? collegeKind === 'bowl_season'
          ? 'bowl_season'
          : 'cfp'
        : 'full_playoff'

  const formatLabel = squaresFormatLabel(sqPool, games)

  return (
    <PublicShell
      kicker={formatLabel}
      title={pool.name}
      aside={
        <>
          {sqPool.reverse_scoring && <Badge variant="outline">Reverse scoring</Badge>}
          {sqPool.numbers_locked ? (
            <Stamp>Numbers locked</Stamp>
          ) : (
            <Badge variant="secondary">Collecting squares</Badge>
          )}
        </>
      }
    >
        {/* Grid - with realtime updates (renders its own card + final winner banner) */}
        <PublicRealtimeGrid
          sqPoolId={sqPool.id}
          initialSquares={squares.map((s) => ({
            id: s.id,
            row_index: s.row_index,
            col_index: s.col_index,
            participant_name: s.participant_name,
            verified: false, // Public view never shows verified status
          }))}
          initialGames={games.map((g) => ({
            id: g.id,
            round: g.round,
            home_score: g.home_score,
            away_score: g.away_score,
            status: g.status,
          }))}
          initialWinners={winners.map((w) => ({
            id: w.id,
            sq_game_id: w.sq_game_id,
            square_id: w.square_id,
            win_type: w.win_type,
            payout: w.payout,
            winner_name: w.winner_name,
          }))}
          rowNumbers={sqPool.row_numbers}
          colNumbers={sqPool.col_numbers}
          gridSize={toGridSize(sqPool.grid_size)}
          numbersLocked={sqPool.numbers_locked ?? false}
          reverseScoring={sqPool.reverse_scoring ?? false}
          homeTeamLabel={homeTeamLabel}
          awayTeamLabel={awayTeamLabel}
          legendMode={legendMode}
        />

        {/* Games and Scores - after lock; a bowl-season pool lists its schedule before lock too */}
        {(sqPool.numbers_locked || bowlSeason) && games.length > 0 && (
          <PublicRealtimeGames
            sqPoolId={sqPool.id}
            initialGames={games}
            initialWinners={winners}
            initialScoreChanges={scoreChanges}
            initialSquares={squares.map((s) => ({
              id: s.id,
              row_index: s.row_index,
              col_index: s.col_index,
              participant_name: s.participant_name,
            }))}
            rowNumbers={sqPool.row_numbers}
            colNumbers={sqPool.col_numbers}
            gridSize={toGridSize(sqPool.grid_size)}
            reverseScoring={sqPool.reverse_scoring ?? false}
            scoringMode={sqPool.scoring_mode}
            winMoments={winMoments(sqPool)}
            eventType={sqPool.event_type ?? 'nfl_playoffs'}
            numbersLocked={sqPool.numbers_locked ?? false}
            refreshesScores={refreshesScores}
          />
        )}

        {/* College pool with no games loaded yet: say so plainly, promising neither bowls nor playoff */}
        {sqPool.numbers_locked && games.length === 0 && bowlSeason && (
          <Card>
            <CardContent className="py-8 text-center">
              <p className="text-muted-foreground">
                The games will be added here before the first kickoff.
              </p>
            </CardContent>
          </Card>
        )}

        {/* Info when not locked */}
        {!sqPool.numbers_locked && (
          <Card>
            <CardContent className="py-8 text-center">
              <p className="text-muted-foreground">
                {bowlSeason
                  ? games.length > 0
                    ? `The grid is still being filled. One grid covers ${coveredGames}; winners show here once the commissioner locks the numbers.`
                    : 'The grid is still being filled. The games will be added here before the first kickoff.'
                  : 'The grid is still being filled. Check back once the commissioner locks the numbers to see games and scores.'}
              </p>
            </CardContent>
          </Card>
        )}
    </PublicShell>
  )
}
