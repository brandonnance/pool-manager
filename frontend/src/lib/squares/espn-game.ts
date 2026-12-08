/**
 * One ESPN game, looked up by its ESPN id. Server only (it calls ESPN).
 *
 * ESPN's per-game summary endpoint finds a game whatever week or day it was
 * played, unlike a scoreboard, which lists only the current week (NFL) or day
 * (college basketball). The reply's `header.competitions[0]` holds the teams,
 * the score, the status and the per-period line scores.
 *
 * The competition is read by `mapCompetition` (espn-competition.ts), the same
 * reader as the college football postseason: a game between periods, delayed
 * or at halftime stays in progress, and a period's score is given only once
 * the game is past that period.
 */
import { isRecord, mapCompetition, str, type CompetitionCore, type TeamNameStyle } from './espn-competition'

/** The sports the squares ESPN sync reads */
export type EspnSport = 'nfl' | 'ncaab' | 'cfb'

/** Give up on ESPN after this long so a slow upstream can't hang a request. */
const ESPN_TIMEOUT_MS = 8_000

const SPORT_PATH: Record<EspnSport, string> = {
  nfl: 'football/nfl',
  ncaab: 'basketball/mens-college-basketball',
  cfb: 'football/college-football',
}

/**
 * How each league's teams are named on a game row, the one place this is
 * decided: NFL pools name teams by nickname ("Chiefs"), March Madness (and
 * college football) by ESPN's full name ("Iowa State Cyclones").
 */
const TEAM_NAME_STYLE: Record<EspnSport, TeamNameStyle> = {
  nfl: 'nickname',
  ncaab: 'full',
  cfb: 'full',
}

export interface EspnGameSnapshot extends CompetitionCore {
  espnGameId: string
  /** ESPN's kickoff time as an ISO instant (`header.competitions[0].date`); null when ESPN sends none */
  gameTime: string | null
}

export function espnSummaryUrl(sport: EspnSport, espnGameId: string): string {
  return `https://site.api.espn.com/apis/site/v2/sports/${SPORT_PATH[sport]}/summary?event=${encodeURIComponent(espnGameId)}`
}

/**
 * Fetch one game from ESPN. Null when ESPN does not know the game; throws when
 * ESPN fails or does not answer within 8 seconds.
 */
export async function fetchEspnGameById(sport: EspnSport, espnGameId: string): Promise<EspnGameSnapshot | null> {
  const res = await fetch(espnSummaryUrl(sport, espnGameId), {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(ESPN_TIMEOUT_MS),
  })
  if (res.status === 400 || res.status === 404) return null
  if (!res.ok) throw new Error(`ESPN ${res.status} ${res.statusText} for game ${espnGameId}`)
  const game = mapEspnSummary(await res.json(), sport)
  return game && game.espnGameId === espnGameId ? game : null
}

/**
 * Map an ESPN summary reply (`header.competitions[0]`) to one game, its teams
 * named in the league's style, with its kickoff time; null if it holds no game.
 */
export function mapEspnSummary(body: unknown, sport: EspnSport): EspnGameSnapshot | null {
  if (!isRecord(body) || !isRecord(body.header)) return null
  const header = body.header
  const comp = Array.isArray(header.competitions) ? header.competitions[0] : undefined
  const id = str(header.id) ?? (isRecord(comp) ? str(comp.id) : null)
  if (!id) return null
  // A final summary carries no period, so the periods listed stand in
  const core = mapCompetition(comp, { teamName: TEAM_NAME_STYLE[sport], periodFromLineScores: true })
  return core ? { espnGameId: id, ...core, gameTime: kickoffTime(comp) } : null
}

/** The competition's kickoff time as an ISO instant; null when it has no usable date. */
function kickoffTime(comp: unknown): string | null {
  const date = new Date(isRecord(comp) ? (str(comp.date) ?? '') : '')
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}
