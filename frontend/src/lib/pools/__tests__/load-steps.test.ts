import { describe, it, expect } from 'vitest'
import { memoryAdmin, ndWeek, type Row } from '@/lib/desperation/__tests__/memory-admin'
import { loadPoolSteps } from '../load-steps'

const NOW = new Date('2026-12-16T18:00:00Z')
const bowl = (over: Row = {}): Row => ({ pool_id: 'b', entries_open: true, lock_at: '2026-12-16T02:00:00Z', ...over })
const nd = (over: Row = {}): Row => ({ id: 'nd1', pool_id: 'd', season_year: 2026, public_slug: 'd', self_join_enabled: true, allow_midseason_join: true, ...over })
const week = (n: number, start: string, lock: string) => ndWeek(n, { first_kickoff_at: start, lock_at: lock })
const WEEKS = [week(1, '2026-09-10T00:20:00Z', '2026-09-13T17:00:00Z'), week(17, '2026-12-31T01:15:00Z', '2027-01-03T18:00:00Z')]

type Pool = { id: string; type: string; status: string }
async function stepOf(pool: Pool, tables: Record<string, Row[]>, now = NOW) {
  return (await loadPoolSteps(memoryAdmin(tables).admin, [pool], now)).get(pool.id)
}

describe('loadPoolSteps', () => {
  it('a Bowl Buster pool follows its entries and its lock', async () => {
    const pool = { id: 'b', type: 'bowl_buster', status: 'open' }
    expect(await stepOf(pool, { bowl_pools: [bowl()] })).toBe('playing')
    expect(await stepOf(pool, { bowl_pools: [bowl({ lock_at: '2026-12-20T02:00:00Z' })] })).toBe('accepting')
    expect(await stepOf(pool, { bowl_pools: [bowl({ lock_at: '2026-12-20T02:00:00Z', entries_open: false })] })).toBe('setup')
  })

  it('an NFL Desperation pool is in progress after Week 1, even while late players may still join', async () => {
    const pool = { id: 'd', type: 'nfl_desperation', status: 'open' }
    const tables = { nd_pools: [nd()], nd_weeks: WEEKS }
    expect(await stepOf(pool, tables, new Date('2026-09-01T00:00:00Z'))).toBe('accepting')
    expect(await stepOf(pool, tables)).toBe('playing')
  })

  it('a Desperation pool with no schedule is still being set up', async () => {
    const pool = { id: 'd', type: 'nfl_desperation', status: 'open' }
    expect(await stepOf(pool, { nd_pools: [nd()], nd_weeks: [] })).toBe('setup')
  })

  it('a Squares pool accepts entries once a name is on its own grid', async () => {
    const pool = { id: 's', type: 'squares', status: 'draft' }
    const sq_pools = [{ id: 'sq1', pool_id: 's', numbers_locked: false }]
    expect(await stepOf(pool, { sq_pools, sq_squares: [] })).toBe('setup')
    // An emptied square, and another pool's square, are not names on this grid
    expect(await stepOf(pool, { sq_pools, sq_squares: [
      { id: 'a', sq_pool_id: 'sq1', participant_name: null }, { id: 'b', sq_pool_id: 'sq2', participant_name: 'Pat' },
    ] })).toBe('setup')
    expect(await stepOf(pool, { sq_pools, sq_squares: [{ id: 'a', sq_pool_id: 'sq1', participant_name: 'Pat' }] })).toBe('accepting')
    expect(await stepOf({ ...pool, status: 'locked' }, { sq_pools: [{ ...sq_pools[0], numbers_locked: true }], sq_squares: [] })).toBe('playing')
  })

  it('a blind draw accepts entries before the draw and is in progress after it', async () => {
    const pool = { id: 'm', type: 'march_madness', status: 'draft' }
    const mm_pools = [{ id: 'mm1', pool_id: 'm', draw_completed: false }]
    expect(await stepOf(pool, { mm_pools, mm_entries: [] })).toBe('setup')
    expect(await stepOf(pool, { mm_pools, mm_entries: [{ id: 'e', mm_pool_id: 'mm1' }] })).toBe('accepting')
    expect(await stepOf({ ...pool, status: 'open' }, { mm_pools: [{ ...mm_pools[0], draw_completed: true }], mm_entries: [] })).toBe('playing')
  })

  it('a finished pool asks nothing more, and a pool whose details cannot be read shows its stored status', async () => {
    const db = memoryAdmin({})
    for (const table of ['bowl_pools', 'nd_pools', 'sq_pools', 'mm_pools']) db.fail({ table, op: 'select' })
    const pools = [
      { id: 'b', type: 'bowl_buster', status: 'open' }, { id: 'd', type: 'nfl_desperation', status: 'open' },
      { id: 's', type: 'squares', status: 'locked' }, { id: 'm', type: 'march_madness', status: 'draft' },
      { id: 'g', type: 'golf', status: 'open' }, { id: 'x', type: 'squares', status: 'completed' },
    ]
    const steps = await loadPoolSteps(db.admin, pools, NOW)
    expect(pools.map((p) => steps.get(p.id))).toEqual(['accepting', 'accepting', 'playing', 'setup', 'accepting', 'finished'])
  })

  it('names on the grid that cannot be read leave the stored status, not "nobody is in"', async () => {
    const db = memoryAdmin({ sq_pools: [{ id: 'sq1', pool_id: 's', numbers_locked: false }], nd_pools: [nd()] })
    db.fail({ table: 'sq_squares', op: 'select' })
    db.fail({ table: 'nd_weeks', op: 'select' })
    const steps = await loadPoolSteps(db.admin, [{ id: 's', type: 'squares', status: 'open' }, { id: 'd', type: 'nfl_desperation', status: 'open' }], NOW)
    expect([steps.get('s'), steps.get('d')]).toEqual(['accepting', 'accepting'])
  })
})
