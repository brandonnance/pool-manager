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
 * On an NFL playoffs or March Madness pool the row also takes ESPN's team names
 * in ESPN's order, in the same write as the scores.
 * The save runs as the signed-in commissioner, so the same row-level rules
 * apply as to any score they enter by hand. Nothing is written from the browser.
 *
 * ESPN is given 8 seconds. Between-period, delayed and halftime statuses are in
 * progress, a reply that says the game has not started writes nothing, and a
 * period's score counts only once the game is past that period (lib/squares/espn-game.ts).
 */
import { NextRequest, NextResponse } from 'next/server'
import { fetchEspnGameById, type EspnGameSnapshot, type EspnSport } from '@/lib/squares/espn-game'
import { isBowlSeason, perGameEspnSport } from '@/lib/squares/event-types'
import { applyEspnScore } from '@/lib/squares/live-sync'
import { isUuid, requireSquaresCommissioner } from '@/lib/squares/server-auth'
import { createClient } from '@/lib/supabase/server'

export interface SyncScoreResponse {
  success: true
  /** ESPN's status for the game: 'scheduled' means nothing was saved */
  status: EspnGameSnapshot['status']
  final: boolean
  lastUpdated: string
}

const NO_STORE = { 'Cache-Control': 'no-store' }

/** ESPN's league for a pool's games: the pool's event type decides. */
function sportForPool(eventType: string | null): EspnSport {
  return perGameEspnSport(eventType) ?? (isBowlSeason(eventType) ? 'cfb' : 'nfl')
}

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
    .select('id, sq_pool_id, espn_game_id, pays_halftime')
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
    snapshot = await fetchEspnGameById(sportForPool(ctx.sqPool.event_type), game.espn_game_id)
  } catch (error) {
    console.error('Sync score: ESPN request failed', error)
    return NextResponse.json({ error: 'Failed to fetch from ESPN API' }, { status: 502 })
  }
  if (!snapshot) {
    return NextResponse.json({ error: `Game ${game.espn_game_id} not found in ESPN data` }, { status: 404 })
  }

  const { data: grid } = await ctx.supabase
    .from('sq_pools')
    .select('numbers_locked, row_numbers, col_numbers, reverse_scoring')
    .eq('id', ctx.sqPool.id)
    .maybeSingle()
  const numbersLocked = grid?.numbers_locked === true

  const result = await applyEspnScore(
    ctx.supabase,
    {
      gameId: game.id,
      sqPoolId: ctx.sqPool.id,
      paysHalftime: game.pays_halftime === true,
      reverseScoring: grid?.reverse_scoring === true,
      rowNumbers: numbersLocked ? (grid?.row_numbers ?? null) : null,
      colNumbers: numbersLocked ? (grid?.col_numbers ?? null) : null,
      // NFL playoffs and March Madness take ESPN's names; College Football keeps its own rule
      takesEspnTeams: perGameEspnSport(ctx.sqPool.event_type) !== null,
    },
    snapshot
  )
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
