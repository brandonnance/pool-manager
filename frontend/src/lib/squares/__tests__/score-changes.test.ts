import { describe, it, expect } from 'vitest'
import { addScoreChange, markGameFinal, reopenGame, FINAL_WIN_TYPES } from '../score-changes'

type Step = { kind: 'insert' | 'update' | 'rpc'; target: string; args: unknown }

/**
 * A stand-in Supabase client: records every write in order and fails the ones
 * named in `fail` ("insert:sq_score_changes", "rpc:replace_sq_game_winners#2").
 */
function fakeSupabase(fail: string[] = [], opts: { updateMatchesNoRow?: boolean } = {}) {
  const steps: Step[] = []
  const seen = new Map<string, number>()
  const outcome = (key: string) => {
    const n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    const failed = fail.includes(key) || fail.includes(`${key}#${n}`)
    return failed ? { message: `${key} failed` } : null
  }
  const client = {
    from: (table: string) => ({
      insert: (values: unknown) => {
        steps.push({ kind: 'insert', target: table, args: values })
        return Promise.resolve({ error: outcome(`insert:${table}`) })
      },
      update: (values: unknown) => {
        steps.push({ kind: 'update', target: table, args: values })
        const error = outcome(`update:${table}`)
        const result = { data: error || opts.updateMatchesNoRow ? [] : [{ id: 'game-1' }], error }
        const chain = { eq: () => chain, select: () => Promise.resolve(result) }
        return chain
      },
    }),
    rpc: (name: string, args: unknown) => {
      steps.push({ kind: 'rpc', target: name, args })
      return Promise.resolve({ error: outcome(`rpc:${name}`) })
    },
  }
  return { client: client as never, steps }
}

const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const squares = digits.flatMap((r) =>
  digits.map((c) => ({ id: `sq-${r}-${c}`, row_index: r, col_index: c, participant_name: `P${r}${c}` }))
)
const grid = { squares, rowNumbers: digits, colNumbers: digits, gridSize: 10 as const, reverseScoring: true }

describe('addScoreChange', () => {
  const input = { gameId: 'game-1', homeScore: 7, awayScore: 3, changeOrder: 2, grid }

  it('saves the score, its winners and the game score, and reports the winners', async () => {
    const { client, steps } = fakeSupabase()
    const result = await addScoreChange(client, input)

    expect(result.error).toBeNull()
    expect(result.winners).toEqual([
      { square_id: 'sq-7-3', win_type: 'score_change', winner_name: 'P73', payout: 2 },
      { square_id: 'sq-3-7', win_type: 'score_change_reverse', winner_name: 'P37', payout: 2 },
    ])
    expect(steps.map((s) => `${s.kind}:${s.target}`)).toEqual([
      'insert:sq_score_changes',
      'rpc:replace_sq_game_winners',
      'update:sq_games',
    ])
    // Winners are written in one transaction, scoped to this score change only
    expect(steps[1].args).toMatchObject({ p_sq_game_id: 'game-1', p_filter_payout: 2 })
    expect(steps[2].args).toEqual({ home_score: 7, away_score: 3, status: 'in_progress' })
  })

  it('gives a same-digit score two wins on the one square when reverse scoring is on', async () => {
    const { client } = fakeSupabase()
    const result = await addScoreChange(client, { ...input, homeScore: 0, awayScore: 0, changeOrder: 1 })
    expect(result.winners.map((w) => [w.square_id, w.win_type])).toEqual([
      ['sq-0-0', 'score_change'],
      ['sq-0-0', 'score_change_reverse'],
    ])
  })

  it('writes nothing more when the score itself does not save, and undoes nothing', async () => {
    // e.g. another commissioner already added score change #2
    const { client, steps } = fakeSupabase(['insert:sq_score_changes'])
    const result = await addScoreChange(client, input)
    expect(result.error).toMatch(/failed/)
    expect(result.winners).toEqual([])
    expect(steps).toHaveLength(1)
  })

  it('takes the score back out when its winners do not save', async () => {
    const { client, steps } = fakeSupabase(['rpc:replace_sq_game_winners'])
    const result = await addScoreChange(client, input)

    expect(result.error).toMatch(/not saved/i)
    expect(result.winners).toEqual([])
    const undo = steps[steps.length - 1]
    expect(undo.target).toBe('delete_sq_score_changes_from')
    expect(undo.args).toMatchObject({ p_sq_game_id: 'game-1', p_from_change_order: 2 })
    expect(steps.some((s) => s.target === 'sq_games')).toBe(false)
  })

  it('takes the score and its winners back out when the game score does not save', async () => {
    const { client, steps } = fakeSupabase(['update:sq_games'])
    const result = await addScoreChange(client, input)
    expect(result.error).toMatch(/not saved/i)
    expect(steps[steps.length - 1].target).toBe('delete_sq_score_changes_from')
  })

  it('says so when even the undo fails, so the commissioner knows to check the log', async () => {
    const { client } = fakeSupabase(['rpc:replace_sq_game_winners', 'rpc:delete_sq_score_changes_from'])
    const result = await addScoreChange(client, input)
    expect(result.error).toMatch(/check the score log/i)
  })
})

describe('markGameFinal', () => {
  const input = { gameId: 'game-1', homeScore: 27, awayScore: 13, grid }

  it('replaces any final winners in one transaction, then marks the game final', async () => {
    const { client, steps } = fakeSupabase()
    const result = await markGameFinal(client, input)

    expect(result.error).toBeNull()
    expect(result.winners.map((w) => w.win_type)).toEqual(['score_change_final', 'score_change_final_reverse'])
    expect(steps.map((s) => `${s.kind}:${s.target}`)).toEqual(['rpc:replace_sq_game_winners', 'update:sq_games'])
    // Replacing (not adding) is what stops two commissioners creating duplicate final winners
    expect(steps[0].args).toMatchObject({ p_filter_win_types: [...FINAL_WIN_TYPES] })
    expect(steps[1].args).toEqual({ status: 'final' })
  })

  it('does not mark the game final when the winners do not save', async () => {
    const { client, steps } = fakeSupabase(['rpc:replace_sq_game_winners'])
    const result = await markGameFinal(client, input)
    expect(result.error).toMatch(/failed/)
    expect(steps.some((s) => s.target === 'sq_games')).toBe(false)
  })

  it('removes the final winners again when the game cannot be marked final', async () => {
    const { client, steps } = fakeSupabase(['update:sq_games'])
    const result = await markGameFinal(client, input)
    expect(result.error).toMatch(/not marked final/i)
    const undo = steps[steps.length - 1]
    expect(undo.target).toBe('replace_sq_game_winners')
    expect(undo.args).toMatchObject({ p_winners: [], p_filter_win_types: [...FINAL_WIN_TYPES] })
  })

  it('treats "no row changed" as a failure (not a commissioner, or the game is gone)', async () => {
    const { client } = fakeSupabase([], { updateMatchesNoRow: true })
    const result = await markGameFinal(client, input)
    expect(result.error).toMatch(/not marked final/i)
  })
})

describe('reopenGame', () => {
  it('puts the game back in progress and removes its final winners', async () => {
    const { client, steps } = fakeSupabase()
    const result = await reopenGame(client, { gameId: 'game-1' })

    expect(result.error).toBeNull()
    expect(steps.map((s) => `${s.kind}:${s.target}`)).toEqual(['update:sq_games', 'rpc:replace_sq_game_winners'])
    expect(steps[0].args).toEqual({ status: 'in_progress' })
    expect(steps[1].args).toMatchObject({ p_winners: [], p_filter_win_types: [...FINAL_WIN_TYPES] })
  })

  it('restores the every-score winners of a hybrid game whose last score was marked Final', async () => {
    const { client, steps } = fakeSupabase()
    const result = await reopenGame(client, {
      gameId: 'game-1',
      hybridFinal: { changeOrder: 9, homeScore: 27, awayScore: 13, markers: ['final'], grid },
    })

    expect(result.error).toBeNull()
    expect(steps.map((s) => `${s.kind}:${s.target}`)).toEqual([
      'update:sq_games',
      'rpc:update_quarter_marker',
      'rpc:replace_sq_game_winners',
    ])
    expect(steps[1].args).toMatchObject({ p_change_order: 9, p_quarters: [] })
    const swap = steps[2].args as { p_winners: Array<{ win_type: string; payout: number }>; p_filter_payout: number; p_filter_win_types: string[] }
    expect(swap.p_filter_payout).toBe(9)
    expect(swap.p_filter_win_types).toEqual(['hybrid_final', 'hybrid_final_reverse'])
    expect(swap.p_winners.map((w) => [w.win_type, w.payout])).toEqual([
      ['score_change', 9],
      ['score_change_reverse', 9],
    ])
  })

  it('keeps the Q3 winner when the same score was marked both Q3 and Final', async () => {
    const { client, steps } = fakeSupabase()
    await reopenGame(client, {
      gameId: 'game-1',
      hybridFinal: { changeOrder: 9, homeScore: 27, awayScore: 13, markers: ['q3', 'final'], grid },
    })
    expect(steps[1].args).toMatchObject({ p_quarters: ['q3'] })
    // only the final rows go; no every-score rows come back while Q3 still holds this score
    expect((steps[2].args as { p_winners: unknown[] }).p_winners).toEqual([])
  })

  it('reports a failure and stops', async () => {
    const { client, steps } = fakeSupabase(['update:sq_games'])
    const result = await reopenGame(client, { gameId: 'game-1' })
    expect(result.error).toMatch(/not reopened/i)
    expect(steps).toHaveLength(1)
  })
})

describe('a pool on a 5×5 grid', () => {
  it('saves a score with the winners on its own squares', async () => {
    const five = Array.from({ length: 25 }, (_, i) => ({ id: `five-${Math.floor(i / 5)}-${i % 5}`, row_index: Math.floor(i / 5), col_index: i % 5, participant_name: `F${i}` }))
    const { client } = fakeSupabase()
    const result = await addScoreChange(client, { gameId: 'game-1', homeScore: 7, awayScore: 3, changeOrder: 2, grid: { ...grid, squares: five, gridSize: 5 } })
    expect(result.winners.map((w) => [w.win_type, w.square_id])).toEqual([['score_change', 'five-3-1'], ['score_change_reverse', 'five-1-3']])
  })
})
