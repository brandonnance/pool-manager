/**
 * @fileoverview Squares: the commissioner's `Sync now` for one game
 * @route POST /api/squares/sync-score  { sqGameId }
 * @auth Signed in, and a commissioner of the game's pool (approved pool commissioner,
 *       org admin or super admin): 401 signed out, 403 otherwise, 404 for an unknown game
 *
 * @description
 * Reads one squares game's current score from ESPN, looked up by the ESPN id
 * saved on the game row (ESPN's per-game summary, so a game from an earlier
 * week is still found), and saves it with `applyEspnScore`
 * (lib/squares/live-sync.ts): the score, then the winners once numbers are
 * locked. ESPN's league comes from the pool's event type, never from the request.
 * Only games linked one by one (`linksGamesToEspnById`: NFL playoffs and March
 * Madness, never a single-game pool) can be synced; any other game is a 400 and
 * nothing is written. The row also takes ESPN's team names in ESPN's order, in
 * the same write as the scores.
 * The save runs as the site, like the refresh page views start, only after the
 * commissioner check above: the change history records what a person typed, and
 * must not name them for ESPN's numbers. Nothing is written from the browser.
 *
 * ESPN is given 8 seconds. Between-period, delayed and halftime statuses are in
 * progress. A reply that says the game has not started writes only ESPN's team
 * names and kickoff time: no score and no status, so a live game is never moved
 * back to scheduled. A period's score counts only once the game is past that
 * period (lib/squares/espn-competition.ts).
 */
import { NextRequest, NextResponse } from 'next/server'
import { fetchEspnGameById, type EspnGameSnapshot } from '@/lib/squares/espn-game'
import { linksGamesToEspnById, perGameEspnSport } from '@/lib/squares/event-types'
import { applyEspnScore, liveSyncGame } from '@/lib/squares/live-sync'
import { isUuid, requireSquaresCommissioner } from '@/lib/squares/server-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

export interface SyncScoreResponse {
  success: true
  /**
   * ESPN's status for the game: 'scheduled' means only ESPN's names and kickoff
   * time were saved, no score or status
   */
  status: EspnGameSnapshot['status']
  final: boolean
  lastUpdated: string
}

const NO_STORE = { 'Cache-Control': 'no-store' }

export const NOT_SYNCABLE_ERROR = "This pool's games are not synced from ESPN one by one."

export const NO_SCORE_ERROR = 'ESPN has no score for this game right now. Nothing was changed.'

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { sqGameId?: unknown } | null
  const sqGameId = body?.sqGameId
  if (!isUuid(sqGameId)) {
    return NextResponse.json({ error: 'Missing sqGameId' }, { status: 400 })
  }

  // The game names its pool and its ESPN id; the caller chooses neither
  const lookup = await createClient()
  const { data: game } = await lookup
    .from('sq_games')
    .select('id, sq_pool_id, espn_game_id, status, pays_halftime, halftime_home_score, halftime_away_score')
    .eq('id', sqGameId)
    .maybeSingle()
  if (!game?.sq_pool_id) return NextResponse.json({ error: 'Game not found' }, { status: 404 })

  const ctx = await requireSquaresCommissioner(game.sq_pool_id)
  if (ctx instanceof NextResponse) return ctx

  // NFL playoffs and March Madness only: College Football games follow their own
  // refresh, and a single-game pool is scored by hand
  const sport = linksGamesToEspnById(ctx.sqPool) ? perGameEspnSport(ctx.sqPool.event_type) : null
  if (!sport) return NextResponse.json({ error: NOT_SYNCABLE_ERROR }, { status: 400 })

  if (!game.espn_game_id) {
    return NextResponse.json({ error: 'This game is not linked to an ESPN game' }, { status: 400 })
  }

  let snapshot: EspnGameSnapshot | null
  try {
    snapshot = await fetchEspnGameById(sport, game.espn_game_id)
  } catch (error) {
    console.error('Sync score: ESPN request failed', error)
    return NextResponse.json({ error: 'Failed to fetch from ESPN API' }, { status: 502 })
  }
  if (!snapshot) {
    return NextResponse.json({ error: `Game ${game.espn_game_id} not found in ESPN data` }, { status: 404 })
  }

  // A finished game never goes back to being played on a reply that has no score for it
  if (game.status === 'final' && snapshot.status === 'in_progress' && (snapshot.homeScore === null || snapshot.awayScore === null)) {
    return NextResponse.json({ error: NO_SCORE_ERROR }, { status: 502 })
  }

  const result = await applyEspnScore(createAdminClient(), await liveSyncGame(ctx.supabase, ctx.sqPool.id, game), snapshot)
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 500, headers: NO_STORE })
  }

  const response: SyncScoreResponse = {
    success: true,
    status: snapshot.status,
    final: result.final,
    lastUpdated: new Date().toISOString(),
  }
  return NextResponse.json(response, { headers: NO_STORE })
}
