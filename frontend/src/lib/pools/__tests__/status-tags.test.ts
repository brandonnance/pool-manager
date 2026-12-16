import { describe, it, expect } from 'vitest'
import { memoryAdmin, ndWeek, type Row } from '@/lib/desperation/__tests__/memory-admin'
import { loadPoolTags } from '../status-tags'

const NOW = new Date('2026-12-16T18:00:00Z')
const bowl = (over: Row = {}): Row => ({ pool_id: 'b', entries_open: true, lock_at: '2026-12-16T02:00:00Z', ...over })
const nd = (over: Row = {}): Row => ({ id: 'nd1', pool_id: 'd', season_year: 2026, public_slug: 'd', self_join_enabled: true, allow_midseason_join: true, ...over })
const week = (n: number, start: string, lock: string, status = 'open') => ndWeek(n, { first_kickoff_at: start, lock_at: lock, status })
const W17 = week(17, '2026-12-31T01:15:00Z', '2027-01-03T18:00:00Z')
const W18 = week(18, '2027-01-09T18:00:00Z', '2027-01-10T18:00:00Z')

async function tagOf(pool: { id: string; type: string; status: string }, tables: Record<string, Row[]>, now = NOW) {
  const db = memoryAdmin(tables)
  return { tag: (await loadPoolTags(db.admin, [pool], now)).get(pool.id), db }
}

describe('loadPoolTags', () => {
  it('a Bowl Buster pool past its lock reads Locked, not Accepting entries', async () => {
    const { tag } = await tagOf({ id: 'b', type: 'bowl_buster', status: 'open' }, { bowl_pools: [bowl()] })
    expect(tag).toEqual({ status: 'locked', label: 'Locked' })
  })

  it('a Bowl Buster pool not taking entries yet says so, and one that is stays Accepting entries', async () => {
    const pools = [{ id: 'b', type: 'bowl_buster', status: 'open' }, { id: 'b2', type: 'bowl_buster', status: 'open' }]
    const db = memoryAdmin({ bowl_pools: [
      bowl({ entries_open: false, lock_at: '2026-12-20T02:00:00Z' }),
      bowl({ pool_id: 'b2', lock_at: '2026-12-20T02:00:00Z' }),
    ] })
    const tags = await loadPoolTags(db.admin, pools, NOW)
    expect(tags.get('b')).toEqual({ status: 'draft', label: 'Not open yet' })
    expect(tags.get('b2')).toEqual({ status: 'open', label: 'Accepting entries' })
  })

  it('an NFL Desperation pool reads In progress once nobody new can join', async () => {
    const pool = { id: 'd', type: 'nfl_desperation', status: 'open' }
    const tables = { nd_pools: [nd()], nd_weeks: [W17, W18] }
    expect((await tagOf(pool, tables)).tag).toEqual({ status: 'open' })
    // Week 18 has locked: there is no later week to join
    expect((await tagOf(pool, tables, new Date('2027-01-10T18:00:00Z'))).tag).toEqual({ status: 'locked' })
    // Or the commissioner takes nobody mid-season
    expect((await tagOf(pool, { ...tables, nd_pools: [nd({ allow_midseason_join: false })] })).tag).toEqual({ status: 'locked' })
  })

  it('a Desperation pool with no schedule yet keeps its own status', async () => {
    const { tag } = await tagOf({ id: 'd', type: 'nfl_desperation', status: 'open' }, { nd_pools: [nd()], nd_weeks: [] })
    expect(tag).toEqual({ status: 'open' })
  })

  it('every other pool, and a pool whose details cannot be read, keeps its own status', async () => {
    const db = memoryAdmin({ bowl_pools: [bowl()] })
    db.fail({ table: 'bowl_pools', op: 'select' })
    const tags = await loadPoolTags(db.admin, [
      { id: 's', type: 'squares', status: 'locked' }, { id: 'b', type: 'bowl_buster', status: 'open' },
    ], NOW)
    expect(tags.get('s')).toEqual({ status: 'locked' })
    expect(tags.get('b')).toEqual({ status: 'open' })
  })
})
