import { describe, it, expect } from 'vitest'
import { mapPostseasonEvent, postseasonSeasonYear, postseasonUrl } from '../espn-postseason'

// Shapes trimmed from real ESPN responses (2025 and 2026 postseason scoreboards)
function competitor(homeAway: 'home' | 'away', name: string | null, score: string, lines: number[] = []) {
  return {
    homeAway,
    score,
    team: name
      ? { id: '135', abbreviation: name.slice(0, 4).toUpperCase(), shortDisplayName: name, displayName: `${name} Team` }
      : { id: homeAway === 'home' ? '-1' : '-2', abbreviation: 'TBD', shortDisplayName: 'TBD', displayName: 'TBD' },
    linescores: lines.map((value, i) => ({ value, displayValue: String(value), period: i + 1 })),
  }
}

function event(opts: {
  id?: string
  headline: string
  date?: string
  status?: string
  period?: number
  clock?: string
  home?: ReturnType<typeof competitor>
  away?: ReturnType<typeof competitor>
}) {
  return {
    id: opts.id ?? '401778314',
    date: opts.date ?? '2025-12-26T21:30Z',
    name: 'Away at Home',
    competitions: [
      {
        notes: [{ type: 'event', headline: opts.headline }],
        status: {
          period: opts.period ?? 0,
          displayClock: opts.clock ?? '0:00',
          type: { name: opts.status ?? 'STATUS_SCHEDULED' },
        },
        competitors: [
          opts.home ?? competitor('home', null, '0'),
          opts.away ?? competitor('away', null, '0'),
        ],
      },
    ],
  }
}

describe('mapPostseasonEvent', () => {
  it('maps a scheduled bowl with unknown teams', () => {
    const game = mapPostseasonEvent(event({ id: '401874403', headline: 'IS4S Salute to Veterans Bowl', date: '2026-12-15T22:30Z' }))
    expect(game).toEqual({
      espn_game_id: '401874403',
      game_name: 'IS4S Salute to Veterans Bowl',
      round: 'cfb_bowl',
      game_time: '2026-12-15T22:30:00.000Z',
      home_team: 'TBD',
      away_team: 'TBD',
      home_score: null,
      away_score: null,
      q1_home_score: null,
      q1_away_score: null,
      halftime_home_score: null,
      halftime_away_score: null,
      q3_home_score: null,
      q3_away_score: null,
      status: 'scheduled',
      canceled: false,
      period: 0,
      clock: '0:00',
    })
  })

  it('sorts each playoff headline into its own round and shortens the name', () => {
    const round = (headline: string) => mapPostseasonEvent(event({ headline }))
    expect(round('College Football Playoff First Round Game')).toMatchObject({ round: 'cfp_r1', game_name: 'Playoff First Round' })
    expect(round('College Football Playoff Quarterfinal at the Rose Bowl Game Presented by Prudential')).toMatchObject({
      round: 'cfp_qf',
      game_name: 'Rose Bowl Game',
    })
    expect(round('College Football Playoff Semifinal at the Capital One Orange Bowl')).toMatchObject({
      round: 'cfp_sf',
      game_name: 'Capital One Orange Bowl',
    })
    expect(round('College Football Playoff National Championship Presented by AT&T')).toMatchObject({
      round: 'cfp_final',
      game_name: 'National Championship',
    })
  })

  it('reads a final game, including an overtime period', () => {
    const game = mapPostseasonEvent(
      event({
        headline: 'Rate Bowl',
        status: 'STATUS_FINAL',
        period: 5,
        home: competitor('home', 'Minnesota', '20', [0, 7, 0, 7, 6]),
        away: competitor('away', 'New Mexico', '17', [3, 3, 0, 8, 3]),
      })
    )
    expect(game).toMatchObject({
      status: 'final',
      home_team: 'Minnesota',
      away_team: 'New Mexico',
      home_score: 20,
      away_score: 17,
      q1_home_score: 0,
      q1_away_score: 3,
      halftime_home_score: 7,
      halftime_away_score: 6,
      q3_home_score: 7,
      q3_away_score: 6,
    })
  })

  it('does not report a halftime score while the second quarter is still being played', () => {
    const game = mapPostseasonEvent(
      event({
        headline: 'Rate Bowl',
        status: 'STATUS_IN_PROGRESS',
        period: 2,
        clock: '4:10',
        home: competitor('home', 'Minnesota', '7', [0, 7]),
        away: competitor('away', 'New Mexico', '6', [3, 3]),
      })
    )
    expect(game).toMatchObject({
      status: 'in_progress',
      home_score: 7,
      away_score: 6,
      q1_home_score: 0,
      q1_away_score: 3,
      halftime_home_score: null,
      halftime_away_score: null,
      period: 2,
      clock: '4:10',
    })
  })

  it('reports the halftime score at halftime and from the third quarter on', () => {
    const half = mapPostseasonEvent(
      event({
        headline: 'Rate Bowl',
        status: 'STATUS_HALFTIME',
        period: 2,
        home: competitor('home', 'Minnesota', '7', [0, 7]),
        away: competitor('away', 'New Mexico', '6', [3, 3]),
      })
    )
    expect(half).toMatchObject({ status: 'in_progress', halftime_home_score: 7, halftime_away_score: 6 })

    const third = mapPostseasonEvent(
      event({
        headline: 'Rate Bowl',
        status: 'STATUS_IN_PROGRESS',
        period: 3,
        home: competitor('home', 'Minnesota', '10', [0, 7, 3]),
        away: competitor('away', 'New Mexico', '6', [3, 3, 0]),
      })
    )
    expect(third).toMatchObject({ halftime_home_score: 7, halftime_away_score: 6, q3_home_score: null })
  })

  it('leaves halftime empty when ESPN sends a final with no period scores', () => {
    const game = mapPostseasonEvent(
      event({
        headline: 'Rate Bowl',
        status: 'STATUS_FINAL',
        period: 4,
        home: competitor('home', 'Minnesota', '20'),
        away: competitor('away', 'New Mexico', '17'),
      })
    )
    expect(game).toMatchObject({ status: 'final', home_score: 20, halftime_home_score: null, halftime_away_score: null })
  })

  it('flags a canceled game and keeps it un-started', () => {
    const game = mapPostseasonEvent(event({ headline: 'Some Bowl', status: 'STATUS_CANCELED' }))
    expect(game).toMatchObject({ canceled: true, status: 'scheduled', home_score: null })
  })

  it('treats a postponed game as still scheduled, not canceled', () => {
    const game = mapPostseasonEvent(event({ headline: 'Some Bowl', status: 'STATUS_POSTPONED' }))
    expect(game).toMatchObject({ canceled: false, status: 'scheduled' })
  })

  it('returns null for junk', () => {
    expect(mapPostseasonEvent(null)).toBeNull()
    expect(mapPostseasonEvent({ id: '1' })).toBeNull()
    expect(mapPostseasonEvent({ ...event({ headline: 'X' }), date: 'not a date' })).toBeNull()
  })
})

describe('postseasonSeasonYear', () => {
  it('uses this year from August on', () => {
    expect(postseasonSeasonYear(new Date('2026-12-06T12:00:00Z'))).toBe(2026)
    expect(postseasonSeasonYear(new Date('2026-08-01T00:00:00Z'))).toBe(2026)
  })

  it('counts January bowls and the title game as last year\'s season', () => {
    expect(postseasonSeasonYear(new Date('2027-01-25T23:00:00Z'))).toBe(2026)
    expect(postseasonSeasonYear(new Date('2027-07-31T23:00:00Z'))).toBe(2026)
  })
})

describe('postseasonUrl', () => {
  it('asks for the whole postseason in one call', () => {
    expect(postseasonUrl(2026)).toBe(
      'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?seasontype=3&dates=2026&groups=80&limit=200'
    )
  })
})
