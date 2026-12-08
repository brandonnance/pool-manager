/**
 * @fileoverview Squares: a game's two teams and its ESPN link, set by a commissioner
 * @route GET  /api/squares/game-teams?sqGameId=&espnGameId=  what ESPN lists for that id (the edit dialog's check)
 * @route POST /api/squares/game-teams  { sqGameId, homeTeam, awayTeam, espnGameId? }
 * @auth Signed in, and a commissioner of the game's own pool (read from the game
 *       row, never from the request): 401 signed out, 403 otherwise, 404 for an unknown game
 *
 * @description
 * On an NFL playoffs or March Madness pool (`linksGamesToEspnById`) a game
 * linked to ESPN takes ESPN's home and away names in ESPN's order (`espnTeams`,
 * lib/squares/live-sync.ts, the same rule as the score refresh and Sync now), so
 * a score is never saved under the other team's name. Names follow the league
 * (`TEAM_NAME_STYLE`, lib/squares/espn-game.ts): NFL nicknames, March Madness
 * full names; the check and the save read them the same way, so the dialog shows
 * what is saved. Saving looks the id up first: an id ESPN does not know is
 * refused (422) and ESPN failing is a 502; either way nothing is written. While
 * ESPN lists a side as TBD the typed names are saved.
 *
 * What a save with an id writes depends on ESPN's reply. A game not started gets
 * the id, the names and ESPN's kickoff time (so the page-view refresh starts it
 * at kickoff). A game under way or over gets everything Sync now writes (names,
 * scores, period scores, status, clock) with the id and kickoff time in the same
 * update, then its winners are settled as Sync now settles them (`applyEspnScore`;
 * winners only once numbers are locked), so a hand-entered score typed under the
 * other team's name ends in ESPN's order too.
 *
 * `espnGameId` left out keeps the game's id; empty clears it; anything but a
 * string is a 400. College Football games take their id from "Load games from
 * ESPN" and single-game pools are scored by hand, so neither may change its id
 * here (400); their typed names save as before. ESPN's league comes from the
 * pool's event type. The write runs as the signed-in commissioner, so the same
 * row-level rules apply.
 */
import { NextRequest, NextResponse } from 'next/server'
import { fetchEspnGameById, type EspnGameSnapshot, type EspnSport } from '@/lib/squares/espn-game'
import { linksGamesToEspnById, perGameEspnSport } from '@/lib/squares/event-types'
import { applyEspnScore, espnTeams, liveSyncGame, type GameRowWrite } from '@/lib/squares/live-sync'
import {
  isUuid,
  requireSquaresCommissioner,
  type SquaresCommissionerContext,
} from '@/lib/squares/server-auth'
import type { EspnGameCheck } from '@/lib/squares/types'
import { createClient } from '@/lib/supabase/server'

export const ESPN_UNKNOWN_GAME_ERROR = 'ESPN has no game with that id.'
export const ESPN_UNREACHABLE_ERROR = 'Could not reach ESPN. Try again.'
export const NOT_LINKABLE_ERROR = "This pool's games are not linked to ESPN by hand."
export const BAD_ESPN_ID_ERROR = "An ESPN game id is the number in the game's ESPN web address."
export const TEAMS_NEEDED_ERROR = 'Enter both teams.'

export interface SaveGameTeamsResponse {
  success: true
  espnGameId: string | null
  homeTeam: string
  awayTeam: string
}

const NO_STORE = { 'Cache-Control': 'no-store' }
const ESPN_ID = /^\d{1,20}$/

const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: NO_STORE })

interface GameRow {
  id: string
  espn_game_id: string | null
  pays_halftime: boolean | null
  halftime_home_score: number | null
  halftime_away_score: number | null
}

interface GameContext {
  game: GameRow
  ctx: SquaresCommissionerContext
  /**
   * The league this pool's games are linked in by hand; null when they are not
   * (College Football, single game)
   */
  sport: EspnSport | null
}

/** The game, its pool's commissioner check, and whether its pool links games to ESPN by hand. */
async function resolveGame(sqGameId: unknown): Promise<GameContext | NextResponse> {
  if (!isUuid(sqGameId)) return fail('Missing sqGameId', 400)

  // The game names its pool; the caller does not
  const lookup = await createClient()
  const { data: game } = await lookup
    .from('sq_games')
    .select('id, sq_pool_id, espn_game_id, pays_halftime, halftime_home_score, halftime_away_score')
    .eq('id', sqGameId)
    .maybeSingle()
  if (!game?.sq_pool_id) return fail('Game not found', 404)

  const ctx = await requireSquaresCommissioner(game.sq_pool_id)
  if (ctx instanceof NextResponse) return ctx

  const sport = linksGamesToEspnById(ctx.sqPool) ? perGameEspnSport(ctx.sqPool.event_type) : null
  return { game, ctx, sport }
}

/** One ESPN lookup: the game, or the reply to send when ESPN does not know it or fails. */
async function lookUp(sport: EspnSport, espnGameId: string): Promise<EspnGameSnapshot | NextResponse> {
  try {
    const snapshot = await fetchEspnGameById(sport, espnGameId)
    return snapshot ?? fail(ESPN_UNKNOWN_GAME_ERROR, 422)
  } catch (error) {
    console.error('Squares game teams: ESPN request failed', error)
    return fail(ESPN_UNREACHABLE_ERROR, 502)
  }
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const espnGameId = (params.get('espnGameId') ?? '').trim()
  const resolved = await resolveGame(params.get('sqGameId'))
  if (resolved instanceof NextResponse) return resolved
  if (!resolved.sport) return fail(NOT_LINKABLE_ERROR, 400)
  if (!ESPN_ID.test(espnGameId)) return fail(BAD_ESPN_ID_ERROR, 400)

  const snapshot = await lookUp(resolved.sport, espnGameId)
  if (snapshot instanceof NextResponse) return snapshot

  const check: EspnGameCheck = {
    espnGameId,
    homeTeam: snapshot.homeTeam,
    awayTeam: snapshot.awayTeam,
    bothNamed: espnTeams(snapshot) !== null,
  }
  return NextResponse.json(check, { headers: NO_STORE })
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const resolved = await resolveGame(body?.sqGameId)
  if (resolved instanceof NextResponse) return resolved
  const { game, ctx, sport } = resolved

  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
  // Left out: the game keeps its id. Empty: the link is cleared. Anything but a
  // string is refused, so a malformed request never clears a link.
  if (body?.espnGameId !== undefined && typeof body.espnGameId !== 'string') return fail(BAD_ESPN_ID_ERROR, 400)
  const espnGameId = body?.espnGameId === undefined ? game.espn_game_id : text(body.espnGameId) || null
  const idChanged = espnGameId !== game.espn_game_id
  if (idChanged && !sport) return fail(NOT_LINKABLE_ERROR, 400)
  if (espnGameId !== null && idChanged && !ESPN_ID.test(espnGameId)) return fail(BAD_ESPN_ID_ERROR, 400)

  let teams = { home_team: text(body?.homeTeam), away_team: text(body?.awayTeam) }
  let snapshot: EspnGameSnapshot | null = null
  if (espnGameId !== null && sport) {
    const found = await lookUp(sport, espnGameId)
    if (found instanceof NextResponse) return found
    snapshot = found
    // ESPN's names in ESPN's order; the typed ones only while ESPN lists a side as TBD
    teams = espnTeams(snapshot) ?? teams
  }
  if (!teams.home_team || !teams.away_team) return fail(TEAMS_NEEDED_ERROR, 400)

  const link: GameRowWrite = {
    ...(idChanged ? { espn_game_id: espnGameId } : {}),
    ...teams,
    ...(snapshot?.gameTime ? { game_time: snapshot.gameTime } : {}),
  }
  if (snapshot && snapshot.status !== 'scheduled') {
    // Under way or over: everything Sync now writes, in the same update as the
    // link, then the winners, so names, scores and winners all follow ESPN
    const live = await liveSyncGame(ctx.supabase, ctx.sqPool.id, game)
    const result = await applyEspnScore(ctx.supabase, live, snapshot, link)
    if (result.error) return fail(result.error, 500)
  } else {
    const { error } = await ctx.supabase.from('sq_games').update(link).eq('id', game.id)
    if (error) return fail(error.message, 500)
  }

  const response: SaveGameTeamsResponse = {
    success: true,
    espnGameId,
    homeTeam: teams.home_team,
    awayTeam: teams.away_team,
  }
  return NextResponse.json(response, { headers: NO_STORE })
}
