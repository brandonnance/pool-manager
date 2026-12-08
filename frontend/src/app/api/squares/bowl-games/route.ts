/**
 * @fileoverview College postseason squares: load games from ESPN, and per-game settings
 * @route POST  /api/squares/bowl-games  { sqPoolId, scope? }                      load / re-load games
 * @route PATCH /api/squares/bowl-games  { gameId, included?, paysHalftime? }      one game's switches
 * @auth Pool commissioner, org admin or super admin
 *
 * @description
 * POST adds games ESPN lists for the season and brings already-loaded games up
 * to date, matched on ESPN's game id. `scope` chooses what is added: 'playoff'
 * (the default) adds the 11 College Football Playoff games, 'all' adds every
 * bowl as well. Games already in the pool are kept and updated either way. Run
 * it again as playoff teams become known. It never writes scores.
 *
 * PATCH leaves a game out or puts it back, and switches a game between
 * "final only" and "final plus halftime". Both are refused once the game has
 * kicked off; the check uses the server's clock and the saved kickoff time.
 */
import { NextRequest, NextResponse } from 'next/server'
import {
  hasKickedOff,
  isLoadScope,
  isPlayoffRound,
  planGameLoad,
  type BowlGameRow,
  type LoadScope,
} from '@/lib/squares/bowl-season'
import { fetchPostseason, postseasonSeasonYear } from '@/lib/squares/espn-postseason'
import { isBowlSeason } from '@/lib/squares/event-types'
import { isUuid, requireSquaresCommissioner } from '@/lib/squares/server-auth'
import { createClient } from '@/lib/supabase/server'

const MIGRATION_HINT =
  'The database is not ready for bowl-season games yet (the bowl-season migration has not been applied).'

/** Postgres errors that mean the bowl-season migration is missing. */
function isMissingMigration(error: { code?: string } | null): boolean {
  // 42703 undefined column (included), 23514 check violation (round)
  return error?.code === '42703' || error?.code === '23514'
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { sqPoolId?: unknown; scope?: unknown } | null
  if (!isUuid(body?.sqPoolId)) {
    return NextResponse.json({ error: 'Missing sqPoolId' }, { status: 400 })
  }
  // The playoff is the default: nobody should have to switch off 35 bowls by hand
  const scope: LoadScope | null = body.scope === undefined ? 'playoff' : isLoadScope(body.scope) ? body.scope : null
  if (!scope) {
    return NextResponse.json({ error: 'Unknown choice of games' }, { status: 400 })
  }

  const ctx = await requireSquaresCommissioner(body.sqPoolId)
  if (ctx instanceof NextResponse) return ctx
  const { supabase, sqPool, pool } = ctx

  if (!isBowlSeason(sqPool.event_type)) {
    return NextResponse.json({ error: 'This is not a bowl-season pool' }, { status: 400 })
  }
  if (pool.status === 'completed') {
    return NextResponse.json({ error: 'This pool is completed' }, { status: 400 })
  }

  let espnGames
  try {
    espnGames = await fetchPostseason(postseasonSeasonYear())
  } catch (error) {
    console.error('Bowl games load: ESPN fetch failed', error)
    return NextResponse.json({ error: 'Could not reach ESPN. Try again in a minute.' }, { status: 502 })
  }
  if (espnGames.length === 0) {
    return NextResponse.json({ error: 'ESPN has not published the bowl schedule yet.' }, { status: 404 })
  }

  const { data: existing, error: readError } = await supabase
    .from('sq_games')
    .select('*')
    .eq('sq_pool_id', sqPool.id)
  if (readError) return NextResponse.json({ error: readError.message }, { status: 500 })

  const plan = planGameLoad((existing ?? []) as BowlGameRow[], espnGames, { scope })

  // Playoff only, and ESPN has bowls up but not the playoff slots: nothing to add yet
  if (scope === 'playoff' && (existing ?? []).length === 0 && !espnGames.some((g) => isPlayoffRound(g.round))) {
    return NextResponse.json({ error: 'ESPN has not listed the playoff games yet.' }, { status: 404 })
  }

  if (plan.inserts.length > 0) {
    const { error } = await supabase
      .from('sq_games')
      .insert(plan.inserts.map((game) => ({ ...game, sq_pool_id: sqPool.id })))
    if (error) {
      const message = isMissingMigration(error) ? MIGRATION_HINT : error.message
      return NextResponse.json({ error: message }, { status: isMissingMigration(error) ? 409 : 500 })
    }
  }

  for (const { id, patch } of plan.updates) {
    const { error } = await supabase.from('sq_games').update(patch).eq('id', id).eq('sq_pool_id', sqPool.id)
    if (error) {
      const message = isMissingMigration(error) ? MIGRATION_HINT : error.message
      return NextResponse.json({ error: message }, { status: isMissingMigration(error) ? 409 : 500 })
    }
  }

  const added = plan.inserts.length
  const updated = plan.updates.length
  const games = (n: number) => `${n} game${n === 1 ? '' : 's'}`
  const message =
    added === 0 && updated === 0
      ? `All ${games(plan.unchanged)} are already up to date.`
      : added > 0 && updated > 0
        ? `Added ${games(added)} and updated ${games(updated)}.`
        : added > 0
          ? `Added ${games(added)}.`
          : `Updated ${games(updated)}.`

  return NextResponse.json({ success: true, added, updated, unchanged: plan.unchanged, message })
}

export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    gameId?: unknown
    included?: unknown
    paysHalftime?: unknown
  } | null
  if (!isUuid(body?.gameId)) {
    return NextResponse.json({ error: 'Missing gameId' }, { status: 400 })
  }
  const patch: { included?: boolean; pays_halftime?: boolean } = {}
  if (typeof body.included === 'boolean') patch.included = body.included
  if (typeof body.paysHalftime === 'boolean') patch.pays_halftime = body.paysHalftime
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: 'Nothing to change' }, { status: 400 })
  }

  // The game names its pool; the caller cannot point one pool's rights at another pool's game
  const lookup = await createClient()
  const { data: game } = await lookup
    .from('sq_games')
    .select('id, sq_pool_id, status, game_time')
    .eq('id', body.gameId)
    .maybeSingle()
  if (!game) return NextResponse.json({ error: 'Game not found' }, { status: 404 })

  const ctx = await requireSquaresCommissioner(game.sq_pool_id)
  if (ctx instanceof NextResponse) return ctx
  const { supabase, sqPool, pool } = ctx

  if (!isBowlSeason(sqPool.event_type)) {
    return NextResponse.json({ error: 'This is not a bowl-season pool' }, { status: 400 })
  }
  if (pool.status === 'completed') {
    return NextResponse.json({ error: 'This pool is completed' }, { status: 400 })
  }
  if (hasKickedOff(game)) {
    return NextResponse.json(
      { error: 'This game has kicked off, so it can no longer be changed.' },
      { status: 409 }
    )
  }

  // status = scheduled in the WHERE: a game that goes live between the check and the write is not changed
  const { data: updated, error } = await supabase
    .from('sq_games')
    .update(patch)
    .eq('id', game.id)
    .eq('status', 'scheduled')
    .select('id, included, pays_halftime')
  if (error) {
    const message = isMissingMigration(error) ? MIGRATION_HINT : error.message
    return NextResponse.json({ error: message }, { status: isMissingMigration(error) ? 409 : 500 })
  }
  if (!updated || updated.length === 0) {
    return NextResponse.json(
      { error: 'This game has kicked off, so it can no longer be changed.' },
      { status: 409 }
    )
  }

  return NextResponse.json({ success: true, game: updated[0] })
}
