import { describe, it, expect, vi } from 'vitest'
import { lockNumbers, secureRandom } from '../pool-controls'
import { isValidGridNumbers } from '../grid-generation'

type Call = { table: string; values: Record<string, unknown>; filters: string[] }

/** A stand-in for the browser Supabase client that records each update and its conditions. */
function fakeSupabase(results: Record<string, { data?: unknown; error?: { message: string } | null }>) {
  const calls: Call[] = []
  const client = {
    from: (table: string) => ({
      update: (values: Record<string, unknown>) => {
        const call: Call = { table, values, filters: [] }
        calls.push(call)
        const result = { data: null, error: null, ...results[table] }
        const chain = {
          eq: (col: string, val: unknown) => (call.filters.push(`${col}=eq.${val}`), chain),
          not: (col: string, op: string, val: unknown) => (call.filters.push(`${col}=not.${op}.${val}`), chain),
          select: () => chain,
          then: (resolve: (v: typeof result) => void) => resolve(result),
        }
        return chain
      },
    }),
  }
  return { client: client as never, calls }
}

const ids = { sqPoolId: 'sq-1', poolId: 'pool-1' }

describe('lockNumbers', () => {
  it('draws 0-9 for rows and columns and marks the pool in progress', async () => {
    const { client, calls } = fakeSupabase({ sq_pools: { data: [{ id: 'sq-1' }] } })
    const result = await lockNumbers(client, ids)

    expect(result).toEqual({ ok: true })
    const lock = calls.find((c) => c.table === 'sq_pools')!
    expect(lock.values.numbers_locked).toBe(true)
    expect(isValidGridNumbers(lock.values.row_numbers as number[])).toBe(true)
    expect(isValidGridNumbers(lock.values.col_numbers as number[])).toBe(true)
    expect(calls.find((c) => c.table === 'pools')!.values).toEqual({ status: 'locked' })
  })

  it('only writes numbers to a pool whose numbers are not locked yet', async () => {
    const { client, calls } = fakeSupabase({ sq_pools: { data: [{ id: 'sq-1' }] } })
    await lockNumbers(client, ids)
    const lock = calls.find((c) => c.table === 'sq_pools')!
    expect(lock.filters).toContain('id=eq.sq-1')
    expect(lock.filters).toContain('numbers_locked=not.is.true')
  })

  it('does not re-draw when someone already locked the numbers, and says so', async () => {
    // The conditional update matched no row: the numbers were locked from another tab
    const { client, calls } = fakeSupabase({ sq_pools: { data: [] } })
    const result = await lockNumbers(client, ids)

    expect(result).toEqual({
      ok: false,
      alreadyLocked: true,
      error: expect.stringMatching(/already locked/i),
    })
    // and the pool's status is left alone
    expect(calls.some((c) => c.table === 'pools')).toBe(false)
  })

  it('reports a database error without touching the pool status', async () => {
    const { client, calls } = fakeSupabase({ sq_pools: { error: { message: 'permission denied' } } })
    const result = await lockNumbers(client, ids)
    expect(result).toEqual({ ok: false, alreadyLocked: false, error: 'permission denied' })
    expect(calls.some((c) => c.table === 'pools')).toBe(false)
  })

  it('uses the draw it is given', async () => {
    const { client, calls } = fakeSupabase({ sq_pools: { data: [{ id: 'sq-1' }] } })
    const draw = vi.fn(() => ({ rowNumbers: [9, 8, 7, 6, 5, 4, 3, 2, 1, 0], colNumbers: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] }))
    await lockNumbers(client, ids, draw)
    expect(calls[0].values.row_numbers).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1, 0])
  })
})

describe('secureRandom', () => {
  it('returns numbers in [0, 1)', () => {
    for (let i = 0; i < 200; i++) {
      const n = secureRandom()
      expect(n).toBeGreaterThanOrEqual(0)
      expect(n).toBeLessThan(1)
    }
  })
})
