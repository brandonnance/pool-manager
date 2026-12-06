import { describe, it, expect } from 'vitest'
import { applyEspnScore } from '../live-sync'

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
}
import type { SyncScoreResponse } from '@/app/api/squares/sync-score/route'

const score: SyncScoreResponse = {
  success: true,
  espnGameId: '401',
  homeTeam: 'Home',
  awayTeam: 'Away',
  isHalftime: false,
  lastUpdated: '2027-01-10T20:00:00Z',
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
})
