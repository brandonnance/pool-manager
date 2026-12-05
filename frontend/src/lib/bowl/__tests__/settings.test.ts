import { describe, it, expect } from 'vitest'
import { bowlSeasonYear, planSetIncluded, ENTRIES_LOCKED_ERROR } from '../settings'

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
const base = { pool: { lock_at_override: false }, games, entryCount: 0 }

describe('planSetIncluded', () => {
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
    expect(planSetIncluded({ ...base, pool: { lock_at_override: true }, gameId: 'a', included: false })).toEqual({ ok: true, lockAt: undefined })
  })
  it('404s an unknown game', () => {
    expect(planSetIncluded({ ...base, gameId: 'zzz', included: false })).toMatchObject({ ok: false, status: 404 })
  })
  it('sets no lock when nothing included has a kickoff', () => {
    const only = [g('a', { kickoff_at: null })]
    expect(planSetIncluded({ ...base, games: only, gameId: 'a', included: false })).toEqual({ ok: true, lockAt: null })
  })
})
