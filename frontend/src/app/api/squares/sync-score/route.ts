/**
 * @fileoverview Squares live score sync (NFL, men's college basketball, college football)
 * @route GET /api/squares/sync-score?sqGameId=<uuid>&sport=nfl|ncaab|cfb
 * @auth Signed in, and a commissioner of the game's pool (approved pool commissioner,
 *       org admin or super admin): 401 signed out, 403 otherwise, 404 for an unknown game
 *
 * @description
 * Reads one squares game's current score from ESPN, looked up by the ESPN id
 * saved on the game row (ESPN's per-game summary, so a game from an earlier
 * week is still found), and returns it. The commissioner's live scoring control
 * saves it with `applyEspnScore` (lib/squares/live-sync.ts); this route writes
 * nothing. `sport` picks ESPN's league and defaults to the NFL.
 *
 * ESPN is given 8 seconds. Between-period, delayed and halftime statuses are in
 * progress, and a period's score is returned only once the game is past that
 * period (lib/squares/espn-game.ts).
 */
import { NextRequest, NextResponse } from 'next/server'
import { espnSportOf, fetchEspnGameById, type EspnGameSnapshot } from '@/lib/squares/espn-game'
import { isUuid, requireSquaresCommissioner } from '@/lib/squares/server-auth'
import { createClient } from '@/lib/supabase/server'

export type SyncScoreResponse = EspnGameSnapshot & { success: true; lastUpdated: string }

const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const sqGameId = searchParams.get('sqGameId')
  if (!isUuid(sqGameId)) {
    return NextResponse.json({ error: 'Missing sqGameId parameter' }, { status: 400 })
  }
  const sport = espnSportOf(searchParams.get('sport'))

  // The game names its pool and its ESPN id; the caller chooses neither
  const lookup = await createClient()
  const { data: game } = await lookup
    .from('sq_games')
    .select('id, sq_pool_id, espn_game_id')
    .eq('id', sqGameId)
    .maybeSingle()
  if (!game?.sq_pool_id) return NextResponse.json({ error: 'Game not found' }, { status: 404 })

  const ctx = await requireSquaresCommissioner(game.sq_pool_id)
  if (ctx instanceof NextResponse) return ctx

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

  const response: SyncScoreResponse = { success: true, ...snapshot, lastUpdated: new Date().toISOString() }
  return NextResponse.json(response, { headers: NO_STORE })
}
