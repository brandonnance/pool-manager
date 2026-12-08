// ESPN college football postseason scoreboard, mapped to squares games.
//
// TODO(after Bowl Buster lands): merge with frontend/src/lib/bowl/espn.ts
// (fetchPostseason / mapBowlEvent on the bowl-buster branch). This is the minimum
// copied from that tested reader, plus the per-period scores squares needs for halftime.

import { TBD_TEAM, isRecord, mapCompetition, str } from './espn-competition'

export { TBD_TEAM }

export type BowlSeasonRound = 'cfb_bowl' | 'cfp_r1' | 'cfp_qf' | 'cfp_sf' | 'cfp_final'

export interface PostseasonGame {
  espn_game_id: string
  game_name: string
  round: BowlSeasonRound
  /** Kickoff, ISO 8601 UTC */
  game_time: string
  /** 'TBD' until ESPN knows the team (playoff slots, unfilled bowls) */
  home_team: string
  away_team: string
  home_score: number | null
  away_score: number | null
  /** Cumulative scores at the end of Q1 / the half / Q3; null until that point is reached */
  q1_home_score: number | null
  q1_away_score: number | null
  halftime_home_score: number | null
  halftime_away_score: number | null
  q3_home_score: number | null
  q3_away_score: number | null
  status: 'scheduled' | 'in_progress' | 'final'
  canceled: boolean
  period: number | null
  clock: string | null
}

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard'

/** Give up on ESPN after this long so a slow upstream can't hang a page. */
const ESPN_TIMEOUT_MS = 8_000

/** The season a bowl game belongs to: January bowls belong to the previous year's season. */
export function postseasonSeasonYear(now: Date = new Date()): number {
  const year = now.getUTCFullYear()
  // Bowl season runs mid-December to late January; from August on, "this season" is this year
  return now.getUTCMonth() >= 7 ? year : year - 1
}

export function postseasonUrl(seasonYear: number): string {
  // One call returns every bowl and playoff game of the season (groups=80 = all FBS)
  return `${BASE}?seasontype=3&dates=${seasonYear}&groups=80&limit=200`
}

export async function fetchPostseason(seasonYear: number): Promise<PostseasonGame[]> {
  const res = await fetch(postseasonUrl(seasonYear), {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(ESPN_TIMEOUT_MS),
  })
  if (!res.ok) {
    throw new Error(`ESPN ${res.status} ${res.statusText} for the ${seasonYear} postseason`)
  }
  const body: unknown = await res.json()
  const events = isRecord(body) && Array.isArray(body.events) ? body.events : []
  return events.map(mapPostseasonEvent).filter((g): g is PostseasonGame => g !== null)
}

function roundOf(headline: string): BowlSeasonRound {
  if (headline.includes('First Round')) return 'cfp_r1'
  if (headline.includes('Quarterfinal')) return 'cfp_qf'
  if (headline.includes('Semifinal')) return 'cfp_sf'
  if (headline.includes('National Championship')) return 'cfp_final'
  return 'cfb_bowl'
}

function nameOf(round: BowlSeasonRound, headline: string): string {
  switch (round) {
    case 'cfb_bowl':
      return headline
    case 'cfp_r1':
      return 'Playoff First Round'
    case 'cfp_final':
      return 'National Championship'
    default: {
      // "College Football Playoff Quarterfinal at the Rose Bowl Presented by X" -> "Rose Bowl"
      const marker = ' at the '
      const i = headline.indexOf(marker)
      const tail = i >= 0 ? headline.slice(i + marker.length) : headline
      return tail.replace(/ Presented by .*$/, '').trim()
    }
  }
}

export function mapPostseasonEvent(event: unknown): PostseasonGame | null {
  if (!isRecord(event)) return null
  const id = str(event.id)
  const comp = Array.isArray(event.competitions) ? event.competitions[0] : undefined
  if (!id || !isRecord(comp)) return null
  const core = mapCompetition(comp, { teamName: 'short', periodFromLineScores: false })
  if (!core) return null

  const date = new Date(str(event.date) ?? str(comp.date) ?? '')
  if (Number.isNaN(date.getTime())) return null

  const headline = (Array.isArray(comp.notes) ? comp.notes : [])
    .map((n) => (isRecord(n) ? str(n.headline) : null))
    .filter((h): h is string => h !== null)
    .join('; ')
  const round = roundOf(headline)

  return {
    espn_game_id: id,
    game_name: nameOf(round, headline) || str(event.name) || id,
    round,
    game_time: date.toISOString(),
    home_team: core.homeTeam,
    away_team: core.awayTeam,
    home_score: core.homeScore,
    away_score: core.awayScore,
    q1_home_score: core.q1HomeScore,
    q1_away_score: core.q1AwayScore,
    halftime_home_score: core.halftimeHomeScore,
    halftime_away_score: core.halftimeAwayScore,
    q3_home_score: core.q3HomeScore,
    q3_away_score: core.q3AwayScore,
    status: core.status,
    canceled: core.canceled,
    period: core.period,
    clock: core.clock,
  }
}
