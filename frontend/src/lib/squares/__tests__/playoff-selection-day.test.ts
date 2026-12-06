import { describe, it, expect } from 'vitest'
import feed from './fixtures/postseason-2026-selection-day.json'
import { mapPostseasonEvent, type PostseasonGame } from '../espn-postseason'
import {
  hasTbdTeam,
  planGameLoad,
  planScoreRefresh,
  postseasonKind,
  type BowlGameRow,
  type NewGame,
} from '../bowl-season'

// ESPN's own postseason listing as it stood on selection day (2026-12-06), cut to
// the 11 playoff games plus two bowls and to the fields the reader uses:
// first-round games with no teams, quarterfinals with one, the rest all TBD.
const SELECTION_DAY = new Date('2026-12-06T21:00:00Z')

type Event = (typeof feed.events)[number]

const read = (events: Event[]): PostseasonGame[] =>
  events.map(mapPostseasonEvent).filter((g): g is PostseasonGame => g !== null)

/** The rows a pool holds once a plan's new games are saved. */
function saved(inserts: NewGame[]): BowlGameRow[] {
  return inserts.map((g) => ({
    ...g,
    id: `row-${g.espn_game_id}`,
    home_score: null,
    away_score: null,
    q1_home_score: null,
    q1_away_score: null,
    halftime_home_score: null,
    halftime_away_score: null,
    q3_home_score: null,
    q3_away_score: null,
    current_period: null,
    current_clock: null,
  }))
}

/** The same listing after ESPN names the teams of one game (same event id). */
function withTeams(eventId: string, home: string, away: string, patch: Partial<Event> = {}): Event[] {
  return feed.events.map((event) => {
    if (event.id !== eventId) return event
    const [competition] = event.competitions
    return {
      ...event,
      ...patch,
      competitions: [
        {
          ...competition,
          competitors: competition.competitors.map((c) => ({
            ...c,
            team:
              c.homeAway === 'home'
                ? { id: '2483', abbreviation: 'HOME', shortDisplayName: home, displayName: home }
                : { id: '256', abbreviation: 'AWAY', shortDisplayName: away, displayName: away },
          })),
        },
      ],
    }
  })
}

describe('a playoff-only pool loaded on selection day, from the real ESPN listing', () => {
  const listing = read(feed.events)
  const load = planGameLoad([], listing, { scope: 'playoff', now: SELECTION_DAY })
  const pool = saved(load.inserts)

  it('loads exactly the 11 playoff games: 4 first round, 4 quarterfinals, 2 semifinals, the championship', () => {
    expect(listing).toHaveLength(13)
    expect(load.inserts).toHaveLength(11)
    const rounds = load.inserts.map((g) => g.round)
    expect(rounds.filter((r) => r === 'cfp_r1')).toHaveLength(4)
    expect(rounds.filter((r) => r === 'cfp_qf')).toHaveLength(4)
    expect(rounds.filter((r) => r === 'cfp_sf')).toHaveLength(2)
    expect(rounds.filter((r) => r === 'cfp_final')).toHaveLength(1)
    expect(postseasonKind(pool)).toBe('playoff')
  })

  it('loads the games with no teams yet as placeholder rows named for their round', () => {
    const firstRound = load.inserts.filter((g) => g.round === 'cfp_r1')
    for (const game of firstRound) {
      expect(game).toMatchObject({ game_name: 'Playoff First Round', home_team: 'TBD', away_team: 'TBD', status: 'scheduled' })
    }
    expect(load.inserts.filter((g) => g.round === 'cfp_qf').map((g) => [g.game_name, g.home_team, g.away_team])).toEqual([
      ['Vrbo Fiesta Bowl', 'Utah', 'TBD'],
      ['Goodyear Cotton Bowl Classic', 'Notre Dame', 'TBD'],
      ['Chick-fil-A Peach Bowl', 'Georgia', 'TBD'],
      ['Rose Bowl', 'Wake Forest', 'TBD'],
    ])
    expect(load.inserts.filter((g) => g.round === 'cfp_sf').map((g) => g.game_name)).toEqual([
      'Capital One Orange Bowl',
      'Allstate Sugar Bowl',
    ])
    expect(load.inserts.at(-1)).toMatchObject({ game_name: 'National Championship', home_team: 'TBD', away_team: 'TBD' })
    expect(pool.every(hasTbdTeam)).toBe(true)
  })

  it('pays halftime on the championship only', () => {
    expect(load.inserts.filter((g) => g.pays_halftime).map((g) => g.round)).toEqual(['cfp_final'])
  })

  it('a later load puts the teams and a moved kickoff on the same row, and adds no row', () => {
    const announced = read(withTeams('401874295', 'Oregon', 'James Madison', { date: '2026-12-19T02:00Z' }))
    const plan = planGameLoad(pool, announced, { scope: 'playoff', now: SELECTION_DAY })
    expect(plan.inserts).toEqual([])
    expect(plan.updates).toEqual([
      {
        id: 'row-401874295',
        patch: { home_team: 'Oregon', away_team: 'James Madison', game_time: '2026-12-19T02:00:00.000Z' },
      },
    ])
    expect(plan.unchanged).toBe(10)
  })

  it('the score refresh fills teams into the same row too, without starting anything', () => {
    const announced = read(withTeams('401874300', 'Georgia', 'Oregon'))
    expect(planScoreRefresh(pool, announced)).toEqual([
      { id: 'row-401874300', patch: { home_team: 'Georgia', away_team: 'Oregon' } },
    ])
  })

  it('running the same listing again changes nothing', () => {
    expect(planGameLoad(pool, listing, { scope: 'playoff', now: SELECTION_DAY })).toEqual({
      inserts: [],
      updates: [],
      unchanged: 11,
    })
    expect(planScoreRefresh(pool, listing)).toEqual([])
  })

  it('adding every bowl afterwards adds only the bowls', () => {
    const plan = planGameLoad(pool, listing, { scope: 'all', now: SELECTION_DAY })
    expect(plan.inserts.map((g) => g.round)).toEqual(['cfb_bowl', 'cfb_bowl'])
    expect(plan.updates).toEqual([])
  })
})
