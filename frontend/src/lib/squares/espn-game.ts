/**
 * One ESPN game, looked up by its ESPN id. Server only (it calls ESPN).
 *
 * ESPN's per-game summary endpoint finds a game whatever week or day it was
 * played, unlike a scoreboard, which lists only the current week (NFL) or day
 * (college basketball). The reply's `header.competitions[0]` holds the teams,
 * the score, the status and the per-period line scores; a summary line score
 * is `{ displayValue }` in period order, a scoreboard one `{ value, period }`,
 * and both are read.
 *
 * Statuses go through `mapEspnStatus`, so a game between periods, delayed or
 * at halftime stays in progress. A period's score is given only once the game
 * is past that period, the rule `mapPostseasonEvent` (espn-postseason.ts)
 * uses for the college football postseason.
 */
import { mapEspnStatus } from '@/lib/desperation/schedule'
import { TBD_TEAM } from './espn-postseason'

/** The sports the squares ESPN sync reads */
export type EspnSport = 'nfl' | 'ncaab' | 'cfb'

/** Give up on ESPN after this long so a slow upstream can't hang a request. */
const ESPN_TIMEOUT_MS = 8_000

const SPORT_PATH: Record<EspnSport, string> = {
  nfl: 'football/nfl',
  ncaab: 'basketball/mens-college-basketball',
  cfb: 'football/college-football',
}

export interface EspnGameSnapshot {
  espnGameId: string
  /** ESPN's home team ('TBD' until ESPN names it) */
  homeTeam: string
  /** ESPN's away team ('TBD' until ESPN names it) */
  awayTeam: string
  /** Null until the game has started */
  homeScore: number | null
  awayScore: number | null
  /**
   * Cumulative scores at the end of period 1, period 2 (the half) and period 3,
   * null until the game is past that period. College basketball plays halves,
   * so there period 1 is the first half and period 2 the second.
   */
  q1HomeScore: number | null
  q1AwayScore: number | null
  halftimeHomeScore: number | null
  halftimeAwayScore: number | null
  q3HomeScore: number | null
  q3AwayScore: number | null
  /** Postponed and canceled games read as scheduled */
  status: 'scheduled' | 'in_progress' | 'final'
  canceled: boolean
  /** ESPN says it is halftime */
  isHalftime: boolean
  period: number | null
  clock: string | null
}

/** The sync route's `sport` values; anything else is the NFL. */
export function espnSportOf(value: string | null | undefined): EspnSport {
  if (value === 'cfb' || value === 'college_football') return 'cfb'
  if (value === 'ncaab' || value === 'march_madness') return 'ncaab'
  return 'nfl'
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
  const game = mapEspnSummary(await res.json())
  return game && game.espnGameId === espnGameId ? game : null
}

type Rec = Record<string, unknown>

function isRecord(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
function str(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null
}
function num(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

function teamName(competitor: Rec): string {
  const team = competitor.team
  if (!isRecord(team)) return TBD_TEAM
  const id = str(team.id)
  const abbr = str(team.abbreviation)
  // Unfilled slots come back as team id "-1"/"-2" with abbreviation "TBD"
  if (!id || id.startsWith('-') || !abbr || abbr === TBD_TEAM) return TBD_TEAM
  return str(team.displayName) ?? abbr
}

function lineScores(competitor: Rec): Rec[] {
  return Array.isArray(competitor.linescores) ? competitor.linescores.filter(isRecord) : []
}

/** Points scored in periods 1..through, or null if any of those periods is missing. */
function cumulative(competitor: Rec, through: number): number | null {
  const lines = lineScores(competitor)
  let total = 0
  for (let period = 1; period <= through; period++) {
    // A scoreboard line names its period; a summary line is in period order
    const line =
      lines.find((l) => num(l.period) === period) ??
      (lines[period - 1] && num(lines[period - 1].period) === null ? lines[period - 1] : undefined)
    const value = line ? (num(line.value) ?? num(line.displayValue)) : null
    if (value === null) return null
    total += value
  }
  return total
}

/** Map an ESPN summary reply (`header.competitions[0]`) to one game; null if it holds no game. */
export function mapEspnSummary(body: unknown): EspnGameSnapshot | null {
  if (!isRecord(body) || !isRecord(body.header)) return null
  const header = body.header
  const comp = Array.isArray(header.competitions) ? header.competitions[0] : undefined
  if (!isRecord(comp) || !Array.isArray(comp.competitors)) return null
  const id = str(header.id) ?? str(comp.id)
  if (!id) return null

  const competitors = comp.competitors.filter(isRecord)
  const home = competitors.find((c) => c.homeAway === 'home')
  const away = competitors.find((c) => c.homeAway === 'away')
  if (!home || !away) return null

  const statusRec = isRecord(comp.status) ? comp.status : {}
  const typeName = (isRecord(statusRec.type) ? str(statusRec.type.name) : null) ?? 'STATUS_SCHEDULED'
  const mapped = mapEspnStatus(typeName)
  const canceled = mapped === 'canceled'
  const status: EspnGameSnapshot['status'] = mapped === 'postponed' || mapped === 'canceled' ? 'scheduled' : mapped
  const started = status === 'in_progress' || status === 'final'
  // A final summary carries no period: the periods ESPN lists stand in for it
  const listed = Math.max(lineScores(home).length, lineScores(away).length)
  const period = num(statusRec.period) ?? (started && listed > 0 ? listed : null)

  // A period's score is settled once the game has moved past it
  const isFinal = status === 'final'
  const past = (p: number) =>
    started && (isFinal || (period !== null && period > p) || (p === 2 && typeName === 'STATUS_HALFTIME'))
  const at = (c: Rec, p: number) => (past(p) ? cumulative(c, p) : null)

  return {
    espnGameId: id,
    homeTeam: teamName(home),
    awayTeam: teamName(away),
    homeScore: started ? num(home.score) : null,
    awayScore: started ? num(away.score) : null,
    q1HomeScore: at(home, 1),
    q1AwayScore: at(away, 1),
    halftimeHomeScore: at(home, 2),
    halftimeAwayScore: at(away, 2),
    q3HomeScore: at(home, 3),
    q3AwayScore: at(away, 3),
    status,
    canceled,
    isHalftime: typeName === 'STATUS_HALFTIME',
    period,
    clock: str(statusRec.displayClock),
  }
}
