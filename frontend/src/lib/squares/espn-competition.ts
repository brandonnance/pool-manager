/**
 * Reading one ESPN competition (`competitions[0]` of a scoreboard event, or
 * `header.competitions[0]` of a per-game summary) into the score fields squares
 * keeps. Shared by the college football postseason reader (espn-postseason.ts)
 * and the by-id game reader (espn-game.ts), so the status and period rules live
 * in one place.
 *
 * - Statuses go through `mapEspnStatus`: between periods, delayed, suspended and
 *   halftime are in progress; postponed and canceled read as scheduled (with
 *   `canceled` set for canceled). A final with a score missing is still in progress.
 * - A period's score is settled once the game has moved past it: final, a later
 *   period, or (for the half) ESPN's halftime status.
 */
import { mapEspnStatus, settledStatus } from '@/lib/desperation/schedule'

export type Rec = Record<string, unknown>

/** ESPN's name for a team slot not filled yet */
export const TBD_TEAM = 'TBD'

export function isRecord(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
export function str(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null
}
export function num(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/**
 * How a team is named:
 * - `short`: ESPN's shortDisplayName ("Minnesota"), else its displayName
 * - `nickname`: shortDisplayName, else the team's `name` ("Chiefs"; a per-game
 *   summary carries no shortDisplayName), else its displayName
 * - `full`: displayName ("Minnesota Golden Gophers")
 */
export type TeamNameStyle = 'short' | 'nickname' | 'full'

/** A competitor's team name in the given style, or TBD for an unfilled slot. */
export function teamName(competitor: Rec, prefer: TeamNameStyle): string {
  const team = competitor.team
  if (!isRecord(team)) return TBD_TEAM
  const id = str(team.id)
  const abbr = str(team.abbreviation)
  // Unfilled slots come back as team id "-1"/"-2" with abbreviation "TBD"
  if (!id || id.startsWith('-') || !abbr || abbr === TBD_TEAM) return TBD_TEAM
  const short = prefer === 'full' ? null : str(team.shortDisplayName)
  const nickname = prefer === 'nickname' ? str(team.name) : null
  return short ?? nickname ?? str(team.displayName) ?? abbr
}

function lineScores(competitor: Rec): Rec[] {
  return Array.isArray(competitor.linescores) ? competitor.linescores.filter(isRecord) : []
}

/**
 * Points scored in periods 1..through, or null if any of those periods is missing.
 * A scoreboard line is `{ value, period }`; a summary line is `{ displayValue }` in period order.
 */
export function cumulative(competitor: Rec, through: number): number | null {
  const lines = lineScores(competitor)
  let total = 0
  for (let period = 1; period <= through; period++) {
    const line =
      lines.find((l) => num(l.period) === period) ??
      (lines[period - 1] && num(lines[period - 1].period) === null ? lines[period - 1] : undefined)
    const value = line ? (num(line.value) ?? num(line.displayValue)) : null
    if (value === null) return null
    total += value
  }
  return total
}

export interface CompetitionCore {
  homeTeam: string
  awayTeam: string
  /** Null until the game has started */
  homeScore: number | null
  awayScore: number | null
  /** Cumulative scores at the end of period 1, 2 (the half) and 3; null until the game is past it */
  q1HomeScore: number | null
  q1AwayScore: number | null
  halftimeHomeScore: number | null
  halftimeAwayScore: number | null
  q3HomeScore: number | null
  q3AwayScore: number | null
  status: 'scheduled' | 'in_progress' | 'final'
  canceled: boolean
  /** ESPN says it is halftime */
  isHalftime: boolean
  period: number | null
  clock: string | null
}

export interface CompetitionOptions {
  /** Which team name to use (see `teamName`) */
  teamName: TeamNameStyle
  /**
   * When ESPN's status has no period (a per-game summary of a finished game),
   * take the number of periods listed in the line scores for a started game.
   */
  periodFromLineScores: boolean
}

/** Map one ESPN competition's teams, scores and status; null without a home and an away competitor. */
export function mapCompetition(comp: unknown, options: CompetitionOptions): CompetitionCore | null {
  if (!isRecord(comp) || !Array.isArray(comp.competitors)) return null
  const competitors = comp.competitors.filter(isRecord)
  const home = competitors.find((c) => c.homeAway === 'home')
  const away = competitors.find((c) => c.homeAway === 'away')
  if (!home || !away) return null

  const statusRec = isRecord(comp.status) ? comp.status : {}
  const type = isRecord(statusRec.type) ? statusRec.type : {}
  const typeName = str(type.name) ?? 'STATUS_SCHEDULED'
  const mapped = mapEspnStatus(typeName, str(type.state))
  const canceled = mapped === 'canceled'
  const started = mapped === 'in_progress' || mapped === 'final'
  const homeScore = started ? num(home.score) : null
  const awayScore = started ? num(away.score) : null
  const status: CompetitionCore['status'] =
    mapped === 'postponed' || mapped === 'canceled' ? 'scheduled' : settledStatus(mapped, homeScore, awayScore)
  const listed = Math.max(lineScores(home).length, lineScores(away).length)
  const period =
    num(statusRec.period) ?? (options.periodFromLineScores && started && listed > 0 ? listed : null)

  // A period's score is settled once the game has moved past it. Periods are
  // counted as football quarters: period 2 ends the half. College basketball
  // (`ncaab`, March Madness) plays two halves, so there period 1 is the first half
  // and period 2 the second: its "halftime" score would be the final. March
  // Madness games do not pay halftime today, so nothing reads it.
  const isFinal = status === 'final'
  const past = (p: number) =>
    started && (isFinal || (period !== null && period > p) || (p === 2 && typeName === 'STATUS_HALFTIME'))
  const at = (c: Rec, p: number) => (past(p) ? cumulative(c, p) : null)

  return {
    homeTeam: teamName(home, options.teamName),
    awayTeam: teamName(away, options.teamName),
    homeScore,
    awayScore,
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
