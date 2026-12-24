// ESPN college-football postseason scoreboard: fetch + map each event to a plain game record.
// Pure mapping (no database); a later sync task consumes MappedBowlGame.

import { mapEspnStatus, settledStatus } from '@/lib/desperation/schedule'
import type { Round, Seeds, TeamSnap } from './bracket'

export interface MappedBowlGame {
  espn_event_id: string
  name: string
  round: Round
  kickoff_at: string
  kickoff_tbd: boolean
  home_team: TeamSnap | null
  away_team: TeamSnap | null
  home_score: number | null
  away_score: number | null
  status: 'scheduled' | 'in_progress' | 'final'
  canceled: boolean
  period: number | null
  clock: string | null
  odds_details: string | null // display only
  odds_provider: string | null
}

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard'

/** Give up on ESPN after this long so a slow upstream can't hang a request. */
const ESPN_TIMEOUT_MS = 8_000

export function postseasonUrl(seasonYear: number): string {
  return `${BASE}?seasontype=3&dates=${seasonYear}&groups=80&limit=200`
}

export async function fetchPostseason(seasonYear: number): Promise<{ events: unknown[] }> {
  const res = await fetch(postseasonUrl(seasonYear), {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(ESPN_TIMEOUT_MS),
  })
  if (!res.ok) {
    throw new Error(`ESPN ${res.status} ${res.statusText} for ${seasonYear} postseason`)
  }
  const body: unknown = await res.json()
  const events = isRecord(body) && Array.isArray(body.events) ? body.events : []
  return { events }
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

function roundOf(headline: string): Round {
  if (headline.includes('First Round')) return 'r1'
  if (headline.includes('Quarterfinal')) return 'qf'
  if (headline.includes('Semifinal')) return 'sf'
  if (headline.includes('National Championship')) return 'final'
  return 'bowl'
}

function nameOf(round: Round, headline: string): string {
  switch (round) {
    case 'bowl':
      return headline
    case 'r1':
      return 'First Round'
    case 'final':
      return 'National Championship'
    default: {
      const marker = ' at the '
      const i = headline.indexOf(marker)
      const tail = i >= 0 ? headline.slice(i + marker.length) : headline
      return tail.replace(/ Presented by .*$/, '').trim()
    }
  }
}

function mapTeam(competitor: Rec): TeamSnap | null {
  const team = competitor.team
  if (!isRecord(team)) return null
  const id = str(team.id)
  const abbr = str(team.abbreviation)
  if (!id || id.startsWith('-') || !abbr || abbr === 'TBD') return null
  const current = isRecord(competitor.curatedRank) ? num(competitor.curatedRank.current) : null
  return {
    id,
    abbr,
    name: str(team.shortDisplayName) ?? str(team.displayName) ?? abbr,
    rank: current !== null && current >= 1 && current <= 25 ? current : null,
    logo: str(team.logo),
  }
}

export function mapBowlEvent(event: unknown): MappedBowlGame | null {
  if (!isRecord(event)) return null
  const id = str(event.id)
  const comp = Array.isArray(event.competitions) ? event.competitions[0] : undefined
  if (!id || !isRecord(comp) || !Array.isArray(comp.competitors)) return null

  const competitors = comp.competitors.filter(isRecord)
  const home = competitors.find(c => c.homeAway === 'home')
  const away = competitors.find(c => c.homeAway === 'away')
  if (!home || !away) return null

  const date = new Date(str(event.date) ?? str(comp.date) ?? '')
  if (Number.isNaN(date.getTime())) return null

  const headline = (Array.isArray(comp.notes) ? comp.notes : [])
    .map(n => (isRecord(n) ? str(n.headline) : null))
    .filter((h): h is string => h !== null)
    .join('; ')
  const round = roundOf(headline)

  const statusRec = isRecord(comp.status) ? comp.status : {}
  const type = isRecord(statusRec.type) ? statusRec.type : {}
  const mapped = mapEspnStatus(str(type.name) ?? 'STATUS_SCHEDULED', str(type.state))
  const canceled = mapped === 'canceled'
  const live = mapped === 'in_progress' || mapped === 'final'
  const homeScore = live ? num(home.score) : null
  const awayScore = live ? num(away.score) : null
  const status: MappedBowlGame['status'] =
    mapped === 'postponed' || mapped === 'canceled' ? 'scheduled' : settledStatus(mapped, homeScore, awayScore)

  const odds = Array.isArray(comp.odds) && isRecord(comp.odds[0]) ? comp.odds[0] : null
  const provider = odds && isRecord(odds.provider) ? str(odds.provider.name) : null

  return {
    espn_event_id: id,
    name: nameOf(round, headline) || str(event.name) || id,
    round,
    kickoff_at: date.toISOString(),
    kickoff_tbd: comp.timeValid === false,
    home_team: mapTeam(home),
    away_team: mapTeam(away),
    home_score: homeScore,
    away_score: awayScore,
    status,
    canceled,
    period: num(statusRec.period),
    clock: str(statusRec.displayClock),
    odds_details: odds ? str(odds.details)?.trim() || null : null,
    odds_provider: provider,
  }
}

export function extractSeeds(games: MappedBowlGame[]): Partial<Seeds> {
  const seeds: Partial<Seeds> = {}
  for (const g of games) {
    if (g.round === 'bowl') continue
    for (const t of [g.home_team, g.away_team]) {
      if (t && t.rank !== null && t.rank >= 1 && t.rank <= 12 && !seeds[t.rank]) seeds[t.rank] = t
    }
  }
  return seeds
}
