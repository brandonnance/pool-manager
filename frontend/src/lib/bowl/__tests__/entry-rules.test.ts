import { describe, it, expect } from 'vitest'
import { entryState, openEntriesBlockers } from '../entry-rules'
import { pool, rows2025, seeds25 } from './helpers'

const T = new Date('2026-12-08T12:00:00Z')
const lock = '2026-12-12T17:00:00.000Z'

describe('entry rules', () => {
  it('entryState', () => {
    expect(entryState({ entries_open: true, lock_at: lock }, 'open', T)).toBe('open')
    expect(entryState({ entries_open: false, lock_at: lock }, 'open', T)).toBe('not_open')
    expect(entryState({ entries_open: true, lock_at: lock }, 'draft', T)).toBe('not_open')
    expect(entryState({ entries_open: true, lock_at: null }, 'open', T)).toBe('not_open')
    expect(entryState({ entries_open: true, lock_at: lock }, 'open', new Date(lock))).toBe('locked') // the instant of kickoff
    expect(entryState({ entries_open: false, lock_at: lock }, 'open', new Date('2026-12-13T00:00:00Z'))).toBe('locked')
  })

  it('openEntriesBlockers', () => {
    const ok = pool({ playoff_seeds: seeds25 as never, seeds_confirmed: true, lock_at: lock })
    expect(openEntriesBlockers(ok, rows2025, T)).toEqual([])
    expect(openEntriesBlockers(ok, [], T)).toEqual(['Sync the schedule from ESPN first.'])
    const tbd = rows2025.map(r => (r.name === 'Pop-Tarts Bowl' ? { ...r, away_team: null } : r))
    expect(openEntriesBlockers(ok, tbd, T)).toEqual(["Pop-Tarts Bowl doesn't have both teams yet. Wait for it or drop it."])
    expect(openEntriesBlockers(ok, tbd.map(r => (r.name === 'Pop-Tarts Bowl' ? { ...r, included: false } : r)), T)).toEqual([])
    expect(openEntriesBlockers({ ...ok, seeds_confirmed: false }, rows2025, T)).toEqual(['Confirm the 12 playoff seeds.'])
    expect(openEntriesBlockers({ ...ok, playoff_seeds: {} as never }, rows2025, T)).toEqual(["The playoff field isn't set yet (need all 12 seeds)."])
    expect(openEntriesBlockers(ok, rows2025, new Date(lock))).toEqual(['The first game has already kicked off.'])
  })
})
