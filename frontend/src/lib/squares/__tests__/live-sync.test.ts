import { describe, it, expect } from 'vitest'
import { applyEspnScore, espnScorePatch } from '../live-sync'
import { mapEspnSummary, type EspnGameSnapshot } from '../espn-game'
import { liveNflReply } from './fixtures/espn-summary-live'

type Step = { kind: string; target: string; args: unknown }

function fakeSupabase(opts: {
  recorded?: Array<{ square_id: string | null; win_type: string }>
  fail?: string[]
} = {}) {
  const steps: Step[] = []
  const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
  const squares = digits.flatMap((r) =>
    digits.map((c) => ({ id: `sq-${r}-${c}`, row_index: r, col_index: c, participant_name: `P${r}${c}` }))
  )
  const failed = (key: string) => (opts.fail?.includes(key) ? { message: `${key} failed` } : null)
  const client = {
    from: (table: string) => ({
      select: () => ({
        eq: () => {
          steps.push({ kind: 'select', target: table, args: null })
          const data = table === 'sq_squares' ? squares : (opts.recorded ?? [])
          return Promise.resolve({ data: failed(`select:${table}`) ? null : data, error: failed(`select:${table}`) })
        },
      }),
      update: (values: unknown) => ({
        eq: () => {
          steps.push({ kind: 'update', target: table, args: values })
          return Promise.resolve({ error: failed(`update:${table}`) })
        },
      }),
    }),
    rpc: (name: string, args: unknown) => {
      steps.push({ kind: 'rpc', target: name, args })
      return Promise.resolve({ error: failed(`rpc:${name}`) })
    },
  }
  return { client: client as never, steps }
}

const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const game = {
  gameId: 'game-1',
  sqPoolId: 'sq-1',
  paysHalftime: false,
  reverseScoring: true,
  rowNumbers: digits,
  colNumbers: digits,
  gridSize: 10 as const,
  takesEspnTeams: true,
  halftimeHomeScore: null,
  halftimeAwayScore: null,
}

const score: EspnGameSnapshot = {
  espnGameId: '401',
  homeTeam: 'Home',
  awayTeam: 'Away',
  isHalftime: false,
  canceled: false,
  status: 'in_progress',
  homeScore: 14,
  awayScore: 7,
  halftimeHomeScore: null,
  halftimeAwayScore: null,
  q1HomeScore: null,
  q1AwayScore: null,
  q3HomeScore: null,
  q3AwayScore: null,
  period: 2,
  clock: '4:12',
  gameTime: null,
}

const winnersWritten = (steps: Step[]) =>
  (steps.find((s) => s.target === 'replace_sq_game_winners')?.args as
    | { p_winners: Array<{ square_id: string; win_type: string }> }
    | undefined)?.p_winners.map((w) => [w.win_type, w.square_id])
const gameUpdate = (steps: Step[]) => steps.find((s) => s.target === 'sq_games')?.args as Record<string, unknown>

describe('applyEspnScore', () => {
  it('during a game just saves the score and clock: no winners yet', async () => {
    const { client, steps } = fakeSupabase()
    const result = await applyEspnScore(client, game, score)
    expect(result).toEqual({ error: null, final: false })
    expect(gameUpdate(steps)).toMatchObject({ status: 'in_progress', home_score: 14, away_score: 7, current_period: 2 })
    expect(steps.some((s) => s.kind === 'rpc')).toBe(false)
  })

  it('at the final whistle saves the winners first, then marks the game final', async () => {
    const { client, steps } = fakeSupabase()
    const result = await applyEspnScore(client, game, { ...score, status: 'final', homeScore: 27, awayScore: 13 })

    expect(result).toEqual({ error: null, final: true })
    expect(winnersWritten(steps)).toEqual([
      ['normal', 'sq-7-3'],
      ['reverse', 'sq-3-7'],
    ])
    const order = steps.map((s) => s.target)
    expect(order.indexOf('replace_sq_game_winners')).toBeLessThan(order.indexOf('sq_games'))
    expect(gameUpdate(steps).status).toBe('final')
  })

  it('a same-digit final is two wins for the one square with reverse scoring on', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(client, game, { ...score, status: 'final', homeScore: 17, awayScore: 7 })
    expect(winnersWritten(steps)).toEqual([
      ['normal', 'sq-7-7'],
      ['reverse', 'sq-7-7'],
    ])
  })

  it('keeps the game open and says so when the winners do not save, so Sync can retry', async () => {
    const { client, steps } = fakeSupabase({ fail: ['rpc:replace_sq_game_winners'] })
    const result = await applyEspnScore(client, game, { ...score, status: 'final', homeScore: 27, awayScore: 13 })

    expect(result.final).toBe(false)
    expect(result.error).toMatch(/winners did not save/i)
    // the score is saved, but the game is not marked final without its winners
    expect(gameUpdate(steps)).toMatchObject({ status: 'in_progress', home_score: 27, away_score: 13 })
  })

  it('records the halftime winner as soon as the half is in, on a game that pays halftime', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(
      client,
      { ...game, paysHalftime: true, reverseScoring: false },
      { ...score, period: 3, halftimeHomeScore: 10, halftimeAwayScore: 3 }
    )
    expect(winnersWritten(steps)).toEqual([['halftime', 'sq-0-3']])
    expect(gameUpdate(steps)).toMatchObject({ halftime_home_score: 10, halftime_away_score: 3, status: 'in_progress' })
  })

  it('ignores the halftime score on a game that does not pay halftime', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(client, game, { ...score, period: 3, halftimeHomeScore: 10, halftimeAwayScore: 3 })
    expect(steps.some((s) => s.kind === 'rpc')).toBe(false)
    expect(gameUpdate(steps)).not.toHaveProperty('halftime_home_score')
  })

  it('does not rewrite winners that are already right', async () => {
    const { client, steps } = fakeSupabase({
      recorded: [{ square_id: 'sq-0-3', win_type: 'halftime' }],
    })
    await applyEspnScore(
      client,
      { ...game, paysHalftime: true, reverseScoring: false },
      { ...score, period: 3, halftimeHomeScore: 10, halftimeAwayScore: 3 }
    )
    expect(steps.some((s) => s.kind === 'rpc')).toBe(false)
  })

  it('reports a failed score save', async () => {
    const { client } = fakeSupabase({ fail: ['update:sq_games'] })
    const result = await applyEspnScore(client, game, score)
    expect(result.error).toMatch(/failed/)
  })

  it('never moves a game back to scheduled: a scheduled reply writes only ESPN\'s teams', async () => {
    const { client, steps } = fakeSupabase()
    const result = await applyEspnScore(client, game, {
      ...score,
      status: 'scheduled',
      homeScore: null,
      awayScore: null,
      period: null,
      clock: null,
    })
    expect(result).toEqual({ error: null, final: false })
    expect(gameUpdate(steps)).toEqual({ home_team: 'Home', away_team: 'Away' })
    expect(steps.some((s) => s.kind === 'rpc')).toBe(false)
  })

  it('a scheduled reply that names a side TBD writes nothing', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(client, game, {
      ...score,
      awayTeam: 'TBD',
      status: 'scheduled',
      homeScore: null,
      awayScore: null,
      period: null,
      clock: null,
    })
    expect(steps.some((s) => s.kind === 'update')).toBe(false)
  })

  it('on a pool that keeps its own names (College Football) writes no team names', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(client, { ...game, takesEspnTeams: false }, score)
    expect(gameUpdate(steps)).toMatchObject({ home_score: 14, away_score: 7 })
    expect(gameUpdate(steps)).not.toHaveProperty('home_team')
    expect(gameUpdate(steps)).not.toHaveProperty('away_team')
  })

  it('saves the score but no winner while numbers are not locked', async () => {
    const { client, steps } = fakeSupabase()
    const result = await applyEspnScore(
      client,
      { ...game, rowNumbers: null, colNumbers: null },
      { ...score, status: 'final', homeScore: 27, awayScore: 13 }
    )
    expect(result).toEqual({ error: null, final: true })
    expect(gameUpdate(steps)).toMatchObject({ status: 'final', home_score: 27, away_score: 13 })
    expect(steps.some((s) => s.kind === 'rpc' || s.target === 'sq_squares')).toBe(false)
  })

  it('keeps the halftime winner from the stored half when the reply carries no halftime score', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(
      client,
      { ...game, paysHalftime: true, reverseScoring: false, halftimeHomeScore: 10, halftimeAwayScore: 3 },
      { ...score, status: 'final', homeScore: 27, awayScore: 13, period: 4 }
    )
    expect(winnersWritten(steps)).toEqual([
      ['halftime', 'sq-0-3'],
      ['normal', 'sq-7-3'],
    ])
    // The stored half is not rewritten
    expect(gameUpdate(steps)).not.toHaveProperty('halftime_home_score')
  })

  it('writes extra columns (the ESPN id when a game is linked) in the same update as the score', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(client, game, { ...score, status: 'final', homeScore: 27, awayScore: 13 }, {
      espn_game_id: '401',
      game_time: '2026-12-19T17:00:00.000Z',
    })
    expect(steps.filter((s) => s.kind === 'update')).toHaveLength(1)
    expect(gameUpdate(steps)).toMatchObject({
      espn_game_id: '401',
      game_time: '2026-12-19T17:00:00.000Z',
      home_team: 'Home',
      status: 'final',
      home_score: 27,
    })
  })

  it('does not take a running second-quarter score as the half, even if one is passed in', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(
      client,
      { ...game, paysHalftime: true, reverseScoring: false },
      { ...score, period: 2, isHalftime: false, halftimeHomeScore: 10, halftimeAwayScore: 3 }
    )
    expect(steps.some((s) => s.kind === 'rpc')).toBe(false)
    expect(gameUpdate(steps)).not.toHaveProperty('halftime_home_score')
  })
})

// ESPN's reply for one game, through the mapper the sync route uses, into applyEspnScore
describe('an ESPN reply run through applyEspnScore on a game that pays halftime', () => {
  // The NFL final fixture (Rams 10, Chiefs 17: quarters 0-7-3-0 and 0-9-0-8) with a live status
  function espnReply(status: string, period: number, quarters: number): EspnGameSnapshot {
    const snapshot = mapEspnSummary(liveNflReply({ status, period, clock: '4:12', quarters }), 'nfl')
    if (!snapshot) throw new Error('fixture did not map')
    return snapshot
  }
  const halftimeGame = { ...game, paysHalftime: true, reverseScoring: false }

  it('in the second quarter records no halftime score and no halftime winner', async () => {
    const { client, steps } = fakeSupabase()
    const result = await applyEspnScore(client, halftimeGame, espnReply('STATUS_IN_PROGRESS', 2, 2))
    expect(result).toEqual({ error: null, final: false })
    expect(gameUpdate(steps)).toMatchObject({ status: 'in_progress', home_score: 7, away_score: 9, current_period: 2 })
    expect(gameUpdate(steps)).not.toHaveProperty('halftime_home_score')
    expect(gameUpdate(steps)).not.toHaveProperty('halftime_away_score')
    expect(steps.some((s) => s.kind === 'rpc')).toBe(false)
  })

  it('at halftime records the halftime score and its winner', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(client, halftimeGame, espnReply('STATUS_HALFTIME', 2, 2))
    expect(gameUpdate(steps)).toMatchObject({ halftime_home_score: 7, halftime_away_score: 9, status: 'in_progress' })
    // home 7 is the row digit, away 9 the column digit
    expect(winnersWritten(steps)).toEqual([['halftime', 'sq-7-9']])
  })

  it('in the third quarter records the halftime score and its winner', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(client, halftimeGame, espnReply('STATUS_IN_PROGRESS', 3, 3))
    expect(gameUpdate(steps)).toMatchObject({ halftime_home_score: 7, halftime_away_score: 9 })
    expect(winnersWritten(steps)).toEqual([['halftime', 'sq-7-9']])
  })

  it('between quarters keeps the game in progress', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(client, halftimeGame, espnReply('STATUS_END_PERIOD', 1, 1))
    expect(gameUpdate(steps).status).toBe('in_progress')
  })
})

// A linked NFL playoffs or March Madness game takes ESPN's teams in ESPN's order
// on every ESPN write, so a score is never saved under the other team's name
describe('espnScorePatch: the teams', () => {
  const sb = { ...score, homeTeam: 'Kansas City Chiefs', awayTeam: 'Buffalo Bills', homeScore: 21, awayScore: 10 }

  it('after kickoff writes ESPN\'s names and ESPN\'s scores together, home score under the home name', () => {
    expect(espnScorePatch(sb, false, true)).toMatchObject({
      home_team: 'Kansas City Chiefs',
      home_score: 21,
      away_team: 'Buffalo Bills',
      away_score: 10,
    })
  })

  it('before kickoff writes only the names', () => {
    expect(espnScorePatch({ ...sb, status: 'scheduled', homeScore: null, awayScore: null }, false, true)).toEqual({
      home_team: 'Kansas City Chiefs',
      away_team: 'Buffalo Bills',
    })
  })

  it('keeps the row\'s names while ESPN lists a side as TBD', () => {
    const patch = espnScorePatch({ ...sb, homeTeam: 'TBD' }, false, true)
    expect(patch).toMatchObject({ home_score: 21, away_score: 10 })
    expect(patch).not.toHaveProperty('home_team')
    expect(patch).not.toHaveProperty('away_team')
    expect(espnScorePatch({ ...sb, awayTeam: 'TBD', status: 'scheduled', homeScore: null, awayScore: null }, false, true)).toBeNull()
  })

  it('before kickoff also writes ESPN\'s kickoff time, since kickoffs move', () => {
    const scheduled = { ...sb, status: 'scheduled' as const, homeScore: null, awayScore: null }
    expect(espnScorePatch({ ...scheduled, gameTime: '2027-01-10T21:30:00.000Z' }, false, true)).toEqual({
      home_team: 'Kansas City Chiefs',
      away_team: 'Buffalo Bills',
      game_time: '2027-01-10T21:30:00.000Z',
    })
    // Even while ESPN lists a side as TBD
    expect(espnScorePatch({ ...scheduled, awayTeam: 'TBD', gameTime: '2027-01-10T21:30:00.000Z' }, false, true)).toEqual({
      game_time: '2027-01-10T21:30:00.000Z',
    })
  })

  it('never clears a kickoff time, and leaves it alone once the game has started', () => {
    expect(espnScorePatch({ ...sb, status: 'scheduled', homeScore: null, awayScore: null, gameTime: null }, false, true))
      .not.toHaveProperty('game_time')
    expect(espnScorePatch({ ...sb, gameTime: '2027-01-10T21:30:00.000Z' }, false, true)).not.toHaveProperty('game_time')
  })

  it('writes no names when told not to', () => {
    expect(espnScorePatch(sb, false, false)).not.toHaveProperty('home_team')
    expect(espnScorePatch({ ...sb, status: 'scheduled' }, false, false)).toBeNull()
  })
})

describe('a pool on a 5×5 grid', () => {
  it('saves the winners by its own size', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(client, { ...game, gridSize: 5 }, { ...score, status: 'final', homeScore: 27, awayScore: 13 })
    // 7 is in the fourth pair (6 and 7), 3 in the second
    expect(winnersWritten(steps)).toEqual([['normal', 'sq-3-1'], ['reverse', 'sq-1-3']])
  })

  it('saves no winner when the pool could not be read', async () => {
    const { client, steps } = fakeSupabase()
    await applyEspnScore(client, { ...game, gridSize: null, rowNumbers: null, colNumbers: null }, { ...score, status: 'final', homeScore: 27, awayScore: 13 })
    expect(winnersWritten(steps)).toBeUndefined()
  })
})
