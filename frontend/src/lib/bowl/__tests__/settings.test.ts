import { describe, it, expect } from 'vitest'
import {
  bowlSeasonYear, planSetIncluded, includeLockReason, ENTRIES_LOCKED_ERROR, ENTRIES_OPEN_ERROR, planSetSeeds, planConfirmSeeds, planOpenEntries,
  SEEDS_LOCKED_ERROR, SEEDS_INCOMPLETE_ERROR, SEEDS_OPEN_ERROR, SEEDS_CHANGED_ERROR,
} from '../settings'
import { pool, rows2025, seeds25, pool25 } from './helpers'

describe('bowlSeasonYear', () => {
  it('uses the previous year before August', () => {
    expect(bowlSeasonYear(new Date(2026, 6, 31))).toBe(2025)
    expect(bowlSeasonYear(new Date(2027, 0, 15))).toBe(2026)
  })
  it('uses the current year from August on', () => {
    expect(bowlSeasonYear(new Date(2026, 7, 1))).toBe(2026)
    expect(bowlSeasonYear(new Date(2026, 11, 4))).toBe(2026)
  })
})

const g = (id: string, over: Record<string, unknown> = {}) => ({
  id, round: 'bowl', included: true, voided: false, kickoff_at: '2026-12-12T17:00:00+00:00', ...over,
})
const games = [
  g('a', { kickoff_at: '2026-12-12T17:00:00+00:00' }),
  g('b', { kickoff_at: '2026-12-15T22:30:00+00:00' }),
  g('f', { round: 'final', kickoff_at: '2027-01-19T00:30:00+00:00' }),
]
const base = { pool: { lock_at_override: false, entries_open: false }, games, entryCount: 0 }

describe('includeLockReason', () => {
  it('is null only while entries are closed and there are none', () => {
    expect(includeLockReason({ entries_open: false }, 0)).toBeNull()
    expect(includeLockReason({ entries_open: true }, 0)).toBe(ENTRIES_OPEN_ERROR)
    expect(includeLockReason({ entries_open: false }, 1)).toBe(ENTRIES_LOCKED_ERROR)
    expect(includeLockReason({ entries_open: true }, 3)).toBe(ENTRIES_LOCKED_ERROR) // the entries-exist reason wins
  })
  it('says what to do while entries are open', () => {
    expect(ENTRIES_OPEN_ERROR).toBe('Close entries first to change which games count.')
  })
})

describe('planSetIncluded', () => {
  it('is refused with 409 while entries are open, even with no entries, in either direction', () => {
    const open = { ...base, pool: { lock_at_override: false, entries_open: true } }
    expect(planSetIncluded({ ...open, gameId: 'a', included: false })).toEqual({ ok: false, status: 409, error: ENTRIES_OPEN_ERROR })
    const dropped = games.map(x => (x.id === 'a' ? { ...x, included: false } : x))
    expect(planSetIncluded({ ...open, games: dropped, gameId: 'a', included: true })).toEqual({ ok: false, status: 409, error: ENTRIES_OPEN_ERROR })
  })
  it('the entries-exist 409 wins when entries are also open', () => {
    expect(planSetIncluded({ ...base, pool: { lock_at_override: false, entries_open: true }, entryCount: 2, gameId: 'a', included: false }))
      .toEqual({ ok: false, status: 409, error: ENTRIES_LOCKED_ERROR })
  })
  it('drops the earliest game and moves the lock to the next kickoff', () => {
    expect(planSetIncluded({ ...base, gameId: 'a', included: false })).toEqual({ ok: true, lockAt: '2026-12-15T22:30:00+00:00' })
  })
  it('re-including restores the earlier lock', () => {
    const dropped = games.map(x => (x.id === 'a' ? { ...x, included: false } : x))
    expect(planSetIncluded({ ...base, games: dropped, gameId: 'a', included: true })).toEqual({ ok: true, lockAt: '2026-12-12T17:00:00+00:00' })
  })
  it('refuses playoff rows', () => {
    expect(planSetIncluded({ ...base, gameId: 'f', included: false })).toMatchObject({ ok: false, status: 400 })
  })
  it('refuses with 409 once entries exist', () => {
    expect(planSetIncluded({ ...base, entryCount: 1, gameId: 'a', included: false })).toEqual({ ok: false, status: 409, error: ENTRIES_LOCKED_ERROR })
  })
  it('leaves lock_at alone under an override', () => {
    expect(planSetIncluded({ ...base, pool: { lock_at_override: true, entries_open: false }, gameId: 'a', included: false })).toEqual({ ok: true, lockAt: undefined })
  })
  it('404s an unknown game', () => {
    expect(planSetIncluded({ ...base, gameId: 'zzz', included: false })).toMatchObject({ ok: false, status: 404 })
  })
  it('sets no lock when nothing included has a kickoff', () => {
    const only = [g('a', { kickoff_at: null })]
    expect(planSetIncluded({ ...base, games: only, gameId: 'a', included: false })).toEqual({ ok: true, lockAt: null })
  })
})

describe('planSetSeeds', () => {
  const input = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), seeds25[i + 1].id]))
  const args = { pool: pool25, games: rows2025, entryCount: 0 }

  it('stores 12 team snaps ranked by seed and clears the confirmation', () => {
    // Swap seeds 1 and 2 so rank must follow the seed number, not the team's old rank.
    const swapped = { ...input, '1': input['2'], '2': input['1'] }
    const plan = planSetSeeds({ ...args, seeds: swapped })
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    const out = plan.patch.playoff_seeds as unknown as Record<string, { id: string; rank: number; name: string }>
    expect(Object.keys(out)).toHaveLength(12)
    for (let n = 1; n <= 12; n++) expect(out[String(n)].rank).toBe(n)
    expect(out['1'].id).toBe(seeds25[2].id)
    expect(out['1'].name).toBe(seeds25[2].name)
    expect(plan.patch.seeds_confirmed).toBe(false)
  })
  it('is refused once any entry exists', () => {
    expect(planSetSeeds({ ...args, entryCount: 1, seeds: input })).toEqual({ ok: false, status: 409, error: SEEDS_LOCKED_ERROR })
  })
  it('is refused with its own 409 while entries are open', () => {
    expect(planSetSeeds({ ...args, pool: { ...pool25, entries_open: true }, seeds: input })).toEqual({ ok: false, status: 409, error: SEEDS_OPEN_ERROR })
  })
  it('the entries-exist 409 wins when entries are also open', () => {
    expect(planSetSeeds({ ...args, pool: { ...pool25, entries_open: true }, entryCount: 2, seeds: input })).toEqual({ ok: false, status: 409, error: SEEDS_LOCKED_ERROR })
  })
  it('rejects a missing seed', () => {
    const { '12': _drop, ...missing } = input
    void _drop
    expect(planSetSeeds({ ...args, seeds: missing })).toMatchObject({ ok: false, status: 400 })
  })
  it('rejects an extra key', () => {
    expect(planSetSeeds({ ...args, seeds: { ...input, '13': seeds25[1].id } })).toMatchObject({ ok: false, status: 400 })
  })
  it('rejects a duplicate team', () => {
    expect(planSetSeeds({ ...args, seeds: { ...input, '2': input['1'] } })).toMatchObject({ ok: false, status: 400 })
  })
  it('rejects an unknown team', () => {
    expect(planSetSeeds({ ...args, seeds: { ...input, '3': 'not-a-team' } })).toMatchObject({ ok: false, status: 400 })
  })
  it('rejects a body that is not an object', () => {
    expect(planSetSeeds({ ...args, seeds: null })).toMatchObject({ ok: false, status: 400 })
  })
})

describe('planConfirmSeeds', () => {
  const shown = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), seeds25[i + 1].id]))
  const unconfirmed = { ...pool25, seeds_confirmed: false }
  it('is 400 when the stored seeds are incomplete', () => {
    expect(planConfirmSeeds({ ...pool(), shown })).toEqual({ ok: false, status: 400, error: SEEDS_INCOMPLETE_ERROR })
  })
  it('is 409 when one pair is swapped', () => {
    expect(planConfirmSeeds({ ...unconfirmed, shown: { ...shown, '1': shown['2'], '2': shown['1'] } })).toEqual({ ok: false, status: 409, error: SEEDS_CHANGED_ERROR })
  })
  it('is 409 when a key is missing', () => {
    const { '12': _drop, ...missing } = shown
    void _drop
    expect(planConfirmSeeds({ ...unconfirmed, shown: missing })).toMatchObject({ ok: false, status: 409 })
  })
  it('is 409 when seeds is not an object', () => {
    expect(planConfirmSeeds({ ...unconfirmed, shown: null })).toMatchObject({ ok: false, status: 409 })
    expect(planConfirmSeeds({ ...unconfirmed, shown: 'x' })).toMatchObject({ ok: false, status: 409 })
  })
  it('confirms when the ids match', () => {
    expect(planConfirmSeeds({ ...unconfirmed, shown })).toEqual({ ok: true, patch: { playoff_seeds: unconfirmed.playoff_seeds, seeds_confirmed: true } })
  })
  it('is a no-op when already confirmed with matching ids', () => {
    expect(planConfirmSeeds({ ...pool25, shown })).toEqual({ ok: true, patch: null })
  })
})

describe('planOpenEntries', () => {
  const now = new Date('2026-12-08T12:00:00Z')
  it('is 409 with the blockers when something stops it', () => {
    const plan = planOpenEntries({ ...pool25, seeds_confirmed: false }, rows2025, now)
    expect(plan).toEqual({
      ok: false, status: 409, error: "Entries can't be opened yet.", blockers: ['Confirm the 12 playoff seeds.'],
    })
  })
  it('returns the patch when clear', () => {
    expect(planOpenEntries(pool25, rows2025, now)).toEqual({ ok: true, patch: { entries_open: true } })
  })
})
