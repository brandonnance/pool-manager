import { describe, it, expect } from 'vitest'
import {
  TEAM_FILL_INTERVAL_MS,
  gameCounts,
  hasKickedOff,
  hasTbdTeam,
  isIncluded,
  needsEspnRefresh,
  planGameLoad,
  planScoreRefresh,
  postseasonKind,
  teamFillDue,
  type BowlGameRow,
} from '../bowl-season'
import type { PostseasonGame } from '../espn-postseason'

const NOW = new Date('2026-12-19T18:00:00Z')
const BEFORE = '2026-12-19T17:00:00.000Z' // kicked off an hour ago
const LATER = '2026-12-20T00:30:00.000Z'
/** "Every bowl and the playoff" */
const ALL = { scope: 'all' as const, now: NOW }
/** "Playoff games only" */
const PLAYOFF = { scope: 'playoff' as const, now: NOW }

function row(over: Partial<BowlGameRow> = {}): BowlGameRow {
  return {
    id: 'g1',
    espn_game_id: '100',
    game_name: 'Rate Bowl',
    home_team: 'Minnesota',
    away_team: 'New Mexico',
    round: 'cfb_bowl',
    game_time: LATER,
    display_order: 1,
    status: 'scheduled',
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
    pays_halftime: false,
    included: true,
    ...over,
  }
}

function espn(over: Partial<PostseasonGame> = {}): PostseasonGame {
  return {
    espn_game_id: '100',
    game_name: 'Rate Bowl',
    round: 'cfb_bowl',
    game_time: LATER,
    home_team: 'Minnesota',
    away_team: 'New Mexico',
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
    ...over,
  }
}

describe('isIncluded', () => {
  it('counts a game unless it was explicitly left out', () => {
    expect(isIncluded({ included: true })).toBe(true)
    expect(isIncluded({ included: undefined })).toBe(true)
    expect(isIncluded({ included: null })).toBe(true)
    expect(isIncluded({ included: false })).toBe(false)
  })
})

describe('hasKickedOff', () => {
  it('is false before the scheduled time', () => {
    expect(hasKickedOff({ status: 'scheduled', game_time: LATER }, NOW)).toBe(false)
  })

  it('is true from the scheduled time on, even if the status has not caught up', () => {
    expect(hasKickedOff({ status: 'scheduled', game_time: BEFORE }, NOW)).toBe(true)
    expect(hasKickedOff({ status: 'scheduled', game_time: NOW.toISOString() }, NOW)).toBe(true)
  })

  it('is true once the game is live or final, whatever the clock says', () => {
    expect(hasKickedOff({ status: 'in_progress', game_time: LATER }, NOW)).toBe(true)
    expect(hasKickedOff({ status: 'final', game_time: null }, NOW)).toBe(true)
  })

  it('is false for a scheduled game with no kickoff time yet', () => {
    expect(hasKickedOff({ status: 'scheduled', game_time: null }, NOW)).toBe(false)
  })
})

describe('gameCounts', () => {
  it('ignores left-out games, so they never block Complete Pool', () => {
    const counts = gameCounts([
      { status: 'final', included: true },
      { status: 'final' },
      { status: 'scheduled', included: false },
    ])
    expect(counts).toEqual({ total: 2, final: 2, excluded: 1, allFinal: true })
  })

  it('is not all final while an included game is unfinished', () => {
    expect(gameCounts([{ status: 'final' }, { status: 'in_progress' }]).allFinal).toBe(false)
  })

  it('is never all final with no counted games', () => {
    expect(gameCounts([]).allFinal).toBe(false)
    expect(gameCounts([{ status: 'scheduled', included: false }]).allFinal).toBe(false)
  })
})

describe('planGameLoad', () => {
  it('inserts every game into an empty pool, in kickoff order, halftime off', () => {
    const plan = planGameLoad(
      [],
      [
        espn({ espn_game_id: '200', game_name: 'Late Bowl', game_time: '2026-12-20T02:00:00.000Z' }),
        espn({ espn_game_id: '100', game_name: 'Early Bowl', game_time: '2026-12-19T22:00:00.000Z' }),
      ],
      ALL
    )
    expect(plan.updates).toEqual([])
    expect(plan.inserts).toEqual([
      {
        espn_game_id: '100',
        game_name: 'Early Bowl',
        home_team: 'Minnesota',
        away_team: 'New Mexico',
        round: 'cfb_bowl',
        game_time: '2026-12-19T22:00:00.000Z',
        display_order: 1,
        status: 'scheduled',
        pays_halftime: false,
        included: true,
      },
      expect.objectContaining({ espn_game_id: '200', display_order: 2 }),
    ])
  })

  it('does nothing when run again with nothing new', () => {
    const plan = planGameLoad([row()], [espn()], ALL)
    expect(plan).toEqual({ inserts: [], updates: [], unchanged: 1 })
  })

  it('treats the same kickoff written two ways as unchanged', () => {
    const plan = planGameLoad([row({ game_time: '2026-12-20T00:30:00+00:00' })], [espn()], ALL)
    expect(plan.updates).toEqual([])
  })

  it('fills in playoff teams once ESPN knows them', () => {
    const plan = planGameLoad(
      [row({ round: 'cfp_qf', home_team: 'TBD', away_team: 'TBD' })],
      [espn({ round: 'cfp_qf', home_team: 'Georgia', away_team: 'TBD' })],
      ALL
    )
    expect(plan.updates).toEqual([{ id: 'g1', patch: { home_team: 'Georgia' } }])
  })

  it('never replaces a known team with TBD', () => {
    const plan = planGameLoad([row()], [espn({ home_team: 'TBD', away_team: 'TBD' })], ALL)
    expect(plan.updates).toEqual([])
  })

  it('follows a kickoff time ESPN moved', () => {
    const moved = '2026-12-21T01:00:00.000Z'
    const plan = planGameLoad([row()], [espn({ game_time: moved })], ALL)
    expect(plan.updates).toEqual([{ id: 'g1', patch: { game_time: moved } }])
  })

  it('leaves the commissioner\'s halftime and left-out choices alone', () => {
    const plan = planGameLoad([row({ pays_halftime: true, included: false })], [espn()], ALL)
    expect(plan.updates).toEqual([])
  })

  it('never writes scores or status', () => {
    const plan = planGameLoad(
      [row()],
      [espn({ status: 'final', home_score: 20, away_score: 17 })],
      ALL
    )
    expect(plan.updates).toEqual([])
  })

  it('keeps the teams and time of a game that has kicked off', () => {
    const plan = planGameLoad(
      [row({ status: 'in_progress', game_time: BEFORE })],
      [espn({ home_team: 'Somebody Else', game_time: LATER, game_name: 'Renamed Bowl' })],
      ALL
    )
    expect(plan.updates).toEqual([])
  })

  it('leaves out a game ESPN reports canceled, new or existing', () => {
    const plan = planGameLoad(
      [row()],
      [espn({ canceled: true }), espn({ espn_game_id: '300', canceled: true })],
      ALL
    )
    expect(plan.updates).toEqual([{ id: 'g1', patch: { included: false } }])
    expect(plan.inserts[0]).toMatchObject({ espn_game_id: '300', included: false })
  })

  it('does not touch a game the commissioner added by hand', () => {
    const manual = row({ id: 'manual', espn_game_id: null })
    const plan = planGameLoad([manual], [espn()], ALL)
    expect(plan.updates).toEqual([])
    expect(plan.inserts).toHaveLength(1)
  })
  // The 2026 postseason as ESPN lists it on selection day, cut down to one bowl
  // either side of the playoff: first round with no teams, later rounds part or all TBD
  const season = [
    espn({ espn_game_id: 'bowl-early', game_name: 'Early Bowl', game_time: '2026-12-18T22:00:00.000Z' }),
    espn({ espn_game_id: 'r1', game_name: 'Playoff First Round', round: 'cfp_r1', game_time: '2026-12-19T01:00:00.000Z', home_team: 'TBD', away_team: 'TBD' }),
    espn({ espn_game_id: 'bowl-mid', game_name: 'Middle Bowl', game_time: '2026-12-27T22:00:00.000Z' }),
    espn({ espn_game_id: 'qf', game_name: 'Rose Bowl', round: 'cfp_qf', game_time: '2027-01-02T01:00:00.000Z', home_team: 'Wake Forest', away_team: 'TBD' }),
    espn({ espn_game_id: 'sf', game_name: 'Capital One Orange Bowl', round: 'cfp_sf', game_time: '2027-01-15T00:30:00.000Z', home_team: 'TBD', away_team: 'TBD' }),
    espn({ espn_game_id: 'final', game_name: 'National Championship', round: 'cfp_final', game_time: '2027-01-26T00:30:00.000Z', home_team: 'TBD', away_team: 'TBD' }),
  ]
  /** What the pool holds after a plan's inserts are saved. */
  const saved = (inserts: ReturnType<typeof planGameLoad>['inserts']): BowlGameRow[] =>
    inserts.map((g) => row({ ...g, id: `row-${g.espn_game_id}` }))

  it('playoff only: adds the playoff games and none of the bowls', () => {
    const plan = planGameLoad([], season, PLAYOFF)
    expect(plan.inserts.map((g) => g.espn_game_id)).toEqual(['r1', 'qf', 'sf', 'final'])
    expect(plan.updates).toEqual([])
  })

  it('playoff only: the championship pays halftime too, every other game is final only', () => {
    const plan = planGameLoad([], season, PLAYOFF)
    expect(plan.inserts.map((g) => [g.round, g.pays_halftime])).toEqual([
      ['cfp_r1', false],
      ['cfp_qf', false],
      ['cfp_sf', false],
      ['cfp_final', true],
    ])
  })

  it('every bowl and the playoff: every game starts final only, the championship included', () => {
    const plan = planGameLoad([], season, ALL)
    expect(plan.inserts).toHaveLength(6)
    expect(plan.inserts.every((g) => g.pays_halftime === false)).toBe(true)
  })

  it('loads a game whose teams are not known yet as a placeholder named for its round', () => {
    const plan = planGameLoad([], season, PLAYOFF)
    expect(plan.inserts[0]).toMatchObject({
      espn_game_id: 'r1',
      game_name: 'Playoff First Round',
      home_team: 'TBD',
      away_team: 'TBD',
      status: 'scheduled',
      included: true,
    })
    expect(plan.inserts[1]).toMatchObject({ game_name: 'Rose Bowl', home_team: 'Wake Forest', away_team: 'TBD' })
  })

  it('a later load fills the teams and kickoff into the same row, never a second one', () => {
    const pool = saved(planGameLoad([], season, PLAYOFF).inserts)
    const announced = season.map((g) =>
      g.espn_game_id === 'r1'
        ? { ...g, home_team: 'Oregon', away_team: 'James Madison', game_time: '2026-12-19T02:00:00.000Z' }
        : g
    )
    // selection day, two weeks before the first kickoff
    const plan = planGameLoad(pool, announced, { scope: 'playoff', now: new Date('2026-12-06T20:00:00Z') })
    expect(plan.inserts).toEqual([])
    expect(plan.updates).toEqual([
      {
        id: 'row-r1',
        patch: { home_team: 'Oregon', away_team: 'James Madison', game_time: '2026-12-19T02:00:00.000Z' },
      },
    ])
  })

  it('still names a TBD team after the scheduled kickoff has passed, but moves nothing else', () => {
    const late = row({ round: 'cfp_qf', home_team: 'Georgia', away_team: 'TBD', game_time: BEFORE })
    const plan = planGameLoad(
      [late],
      [espn({ round: 'cfp_qf', home_team: 'Somebody Else', away_team: 'Oregon', game_time: LATER, game_name: 'Renamed Bowl' })],
      ALL
    )
    expect(plan.updates).toEqual([{ id: 'g1', patch: { away_team: 'Oregon' } }])
  })

  it('a wider load later adds the bowls, duplicates nothing and keeps the halftime choices', () => {
    const pool = saved(planGameLoad([], season, PLAYOFF).inserts)
    const plan = planGameLoad(pool, season, ALL)
    expect(plan.inserts.map((g) => g.espn_game_id)).toEqual(['bowl-early', 'bowl-mid'])
    expect(plan.inserts.every((g) => g.pays_halftime === false)).toBe(true)
    // the playoff rows, the championship's "Final + half" included, are not touched
    expect(plan.updates).toEqual([])
    expect(plan.unchanged).toBe(4)
  })

  it('a playoff-only load after a wide one leaves the bowls alone', () => {
    const pool = saved(planGameLoad([], season, ALL).inserts)
    const plan = planGameLoad(pool, season, PLAYOFF)
    expect(plan).toEqual({ inserts: [], updates: [], unchanged: 6 })
  })

  it('still brings a bowl already in the pool up to date on a playoff-only load', () => {
    const pool = saved(planGameLoad([], season, ALL).inserts)
    const moved = '2026-12-28T01:00:00.000Z'
    const plan = planGameLoad(
      pool,
      season.map((g) => (g.espn_game_id === 'bowl-mid' ? { ...g, game_time: moved } : g)),
      PLAYOFF
    )
    expect(plan.updates).toEqual([{ id: 'row-bowl-mid', patch: { game_time: moved } }])
  })

  it('numbers games by kickoff across the whole season, so adding bowls later renumbers nothing', () => {
    const plan = planGameLoad([], season, PLAYOFF)
    expect(plan.inserts.map((g) => g.display_order)).toEqual([2, 4, 5, 6])
  })
})

describe('needsEspnRefresh', () => {
  it('is false when every game is days away', () => {
    expect(needsEspnRefresh([row({ game_time: '2026-12-26T17:00:00Z' })], NOW)).toBe(false)
  })

  it('is false with no games', () => {
    expect(needsEspnRefresh([], NOW)).toBe(false)
  })

  it('is true when a game is live', () => {
    expect(needsEspnRefresh([row({ status: 'in_progress' })], NOW)).toBe(true)
  })

  it('is true from five minutes before a scheduled kickoff', () => {
    expect(needsEspnRefresh([row({ game_time: '2026-12-19T18:04:00Z' })], NOW)).toBe(true)
    expect(needsEspnRefresh([row({ game_time: '2026-12-19T18:10:00Z' })], NOW)).toBe(false)
  })

  it('is false once everything is final', () => {
    expect(needsEspnRefresh([row({ status: 'final', game_time: BEFORE })], NOW)).toBe(false)
  })

  it('is true for a final game that pays halftime but has no halftime score yet', () => {
    expect(needsEspnRefresh([row({ status: 'final', pays_halftime: true })], NOW)).toBe(true)
    expect(
      needsEspnRefresh(
        [row({ status: 'final', pays_halftime: true, halftime_home_score: 7, halftime_away_score: 6 })],
        NOW
      )
    ).toBe(false)
  })

  it('ignores left-out games and games with no ESPN id', () => {
    expect(needsEspnRefresh([row({ status: 'in_progress', included: false })], NOW)).toBe(false)
    expect(needsEspnRefresh([row({ status: 'in_progress', espn_game_id: null })], NOW)).toBe(false)
  })
})

describe('planScoreRefresh', () => {
  it('moves a game to in progress with its score and clock', () => {
    const updates = planScoreRefresh(
      [row({ game_time: BEFORE })],
      [espn({ status: 'in_progress', home_score: 7, away_score: 3, period: 1, clock: '2:15', game_time: BEFORE })]
    )
    expect(updates).toEqual([
      {
        id: 'g1',
        patch: { status: 'in_progress', home_score: 7, away_score: 3, current_period: 1, current_clock: '2:15' },
      },
    ])
  })

  it('records the halftime score when ESPN has it, whether or not the game pays halftime', () => {
    const updates = planScoreRefresh(
      [row({ status: 'in_progress', home_score: 7, away_score: 6, current_period: 2, current_clock: '0:00' })],
      [
        espn({
          status: 'in_progress',
          home_score: 7,
          away_score: 6,
          period: 3,
          clock: '15:00',
          q1_home_score: 0,
          q1_away_score: 3,
          halftime_home_score: 7,
          halftime_away_score: 6,
        }),
      ]
    )
    expect(updates[0].patch).toEqual({
      current_period: 3,
      current_clock: '15:00',
      q1_home_score: 0,
      q1_away_score: 3,
      halftime_home_score: 7,
      halftime_away_score: 6,
    })
  })

  it('marks a game final', () => {
    const updates = planScoreRefresh(
      [row({ status: 'in_progress', home_score: 14, away_score: 17, current_period: 4, current_clock: '0:30' })],
      [espn({ status: 'final', home_score: 20, away_score: 17, period: 4, clock: '0:00' })]
    )
    expect(updates[0].patch).toEqual({ status: 'final', home_score: 20, current_clock: '0:00' })
  })

  it('writes nothing when nothing changed', () => {
    const live = { status: 'in_progress' as const, home_score: 7, away_score: 3 }
    expect(
      planScoreRefresh(
        [row({ ...live, current_period: 1, current_clock: '2:15' })],
        [espn({ ...live, period: 1, clock: '2:15' })]
      )
    ).toEqual([])
  })

  it('does not re-score a game that is already final here', () => {
    const updates = planScoreRefresh(
      [row({ status: 'final', home_score: 21, away_score: 17 })],
      [espn({ status: 'final', home_score: 20, away_score: 17 })]
    )
    expect(updates).toEqual([])
  })

  it('fills in the halftime score of a finished game after the fact', () => {
    const updates = planScoreRefresh(
      [row({ status: 'final', home_score: 20, away_score: 17, pays_halftime: true })],
      [espn({ status: 'final', home_score: 20, away_score: 17, halftime_home_score: 7, halftime_away_score: 6 })]
    )
    expect(updates).toEqual([{ id: 'g1', patch: { halftime_home_score: 7, halftime_away_score: 6 } }])
  })

  it('never blanks a halftime score ESPN stops sending', () => {
    const updates = planScoreRefresh(
      [row({ status: 'in_progress', home_score: 10, away_score: 6, halftime_home_score: 7, halftime_away_score: 6, current_period: 3, current_clock: '9:00' })],
      [espn({ status: 'in_progress', home_score: 10, away_score: 6, period: 3, clock: '9:00' })]
    )
    expect(updates).toEqual([])
  })

  it('never sends a live game back to scheduled', () => {
    const updates = planScoreRefresh(
      [row({ status: 'in_progress', home_score: 7, away_score: 3 })],
      [espn({ status: 'scheduled' })]
    )
    expect(updates).toEqual([])
  })

  it('does not score a game that was left out', () => {
    const updates = planScoreRefresh(
      [row({ included: false })],
      [espn({ status: 'final', home_score: 20, away_score: 17 })]
    )
    expect(updates).toEqual([])
  })

  it('leaves out a game ESPN cancels before it starts', () => {
    const updates = planScoreRefresh([row()], [espn({ canceled: true })])
    expect(updates).toEqual([{ id: 'g1', patch: { included: false } }])
  })

  it('follows teams and a moved kickoff until the game starts', () => {
    const moved = '2026-12-21T01:00:00.000Z'
    const updates = planScoreRefresh(
      [row({ home_team: 'TBD' })],
      [espn({ home_team: 'Minnesota', game_time: moved })]
    )
    expect(updates).toEqual([{ id: 'g1', patch: { home_team: 'Minnesota', game_time: moved } }])
  })

  it('fills in a team ESPN now knows even when the first look comes after kickoff', () => {
    const updates = planScoreRefresh(
      [row({ round: 'cfp_qf', home_team: 'Georgia', away_team: 'TBD', game_time: BEFORE })],
      [
        espn({
          round: 'cfp_qf',
          home_team: 'Georgia',
          away_team: 'Oregon',
          game_time: BEFORE,
          status: 'in_progress',
          home_score: 7,
          away_score: 0,
          period: 1,
          clock: '9:00',
        }),
      ]
    )
    expect(updates).toEqual([
      {
        id: 'g1',
        patch: {
          away_team: 'Oregon',
          status: 'in_progress',
          home_score: 7,
          away_score: 0,
          current_period: 1,
          current_clock: '9:00',
        },
      },
    ])
  })

  it('never starts or scores a game while one of its teams is still unknown', () => {
    const tbd = row({ round: 'cfp_sf', home_team: 'TBD', away_team: 'TBD', game_time: BEFORE })
    const live = espn({ round: 'cfp_sf', home_team: 'TBD', away_team: 'TBD', game_time: BEFORE, status: 'in_progress', home_score: 7, away_score: 3 })
    expect(planScoreRefresh([tbd], [live])).toEqual([])
    expect(planScoreRefresh([tbd], [{ ...live, status: 'final', home_score: 27, away_score: 13 }])).toEqual([])
  })

  it('skips games ESPN did not return and games with no ESPN id', () => {
    expect(planScoreRefresh([row({ espn_game_id: '999' }), row({ id: 'm', espn_game_id: null })], [espn()])).toEqual([])
  })
})

describe('hasTbdTeam', () => {
  it('is true while either team is still a placeholder', () => {
    expect(hasTbdTeam({ home_team: 'TBD', away_team: 'TBD' })).toBe(true)
    expect(hasTbdTeam({ home_team: 'Georgia', away_team: 'TBD' })).toBe(true)
    expect(hasTbdTeam({ home_team: ' tbd ', away_team: 'Oregon' })).toBe(true)
    expect(hasTbdTeam({ home_team: '', away_team: 'Oregon' })).toBe(true)
  })

  it('is false once both teams are named', () => {
    expect(hasTbdTeam({ home_team: 'Georgia', away_team: 'Oregon' })).toBe(false)
  })
})

describe('postseasonKind', () => {
  const g = (round: string, included = true) => ({ round, included })

  it('is undecided until the pool has a game that counts', () => {
    expect(postseasonKind(undefined)).toBe('undecided')
    expect(postseasonKind([])).toBe('undecided')
    expect(postseasonKind([g('cfb_bowl', false)])).toBe('undecided')
  })

  it('is a playoff pool when only playoff games count', () => {
    expect(postseasonKind([g('cfp_r1'), g('cfp_qf'), g('cfp_sf'), g('cfp_final')])).toBe('playoff')
  })

  it('is a playoff pool when every bowl was left out', () => {
    expect(postseasonKind([g('cfb_bowl', false), g('cfp_final')])).toBe('playoff')
  })

  it('is a bowl-season pool as soon as one bowl counts', () => {
    expect(postseasonKind([g('cfb_bowl'), g('cfp_final')])).toBe('bowl_season')
  })
})

describe('teamFillDue', () => {
  const waiting = [row({ round: 'cfp_sf', home_team: 'TBD', away_team: 'TBD', game_time: '2027-01-15T00:30:00.000Z' })]
  const at = (iso: string) => new Date(iso)

  it('is never due when every team is known', () => {
    expect(teamFillDue([row()], null, NOW)).toBe(false)
  })

  it('is due the first time a pool with an unknown team is looked at', () => {
    expect(teamFillDue(waiting, null, NOW)).toBe(true)
  })

  it('is due once per half hour, not on every view', () => {
    expect(TEAM_FILL_INTERVAL_MS).toBe(30 * 60 * 1000)
    expect(teamFillDue(waiting, '2026-12-19T18:02:00.000Z', at('2026-12-19T18:10:00Z'))).toBe(false)
    expect(teamFillDue(waiting, '2026-12-19T18:02:00.000Z', at('2026-12-19T18:29:59Z'))).toBe(false)
    expect(teamFillDue(waiting, '2026-12-19T18:02:00.000Z', at('2026-12-19T18:30:00Z'))).toBe(true)
    expect(teamFillDue(waiting, '2026-12-19T17:55:00.000Z', at('2026-12-19T18:10:00Z'))).toBe(true)
  })

  it('ignores left-out games, started games and games with no ESPN id', () => {
    const tbd = { home_team: 'TBD', away_team: 'TBD' }
    expect(teamFillDue([row({ ...tbd, included: false })], null, NOW)).toBe(false)
    expect(teamFillDue([row({ ...tbd, status: 'final' })], null, NOW)).toBe(false)
    expect(teamFillDue([row({ ...tbd, espn_game_id: null })], null, NOW)).toBe(false)
  })
})
