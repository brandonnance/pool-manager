import { describe, it, expect } from 'vitest'
import {
  planConfirmChange, planVoid, planUnvoid, seenOf,
  NOTHING_PENDING_ERROR, CHANGED_AGAIN_ERROR, TEAMS_NOT_KNOWN_ERROR, PLAYOFF_CANCEL_ERROR,
  VOID_BEFORE_LOCK_ERROR, VOID_REASON_ERROR, VOID_REASON_TEAMS, VOID_REASON_CANCELED,
} from '../game-actions'
import type { BowlGameRow, PendingChange } from '../sync'
import type { TeamSnap } from '../bracket'

const team = (id: string): TeamSnap => ({ id, abbr: id, name: `Team ${id}`, rank: null, logo: null })
const NOW = new Date('2026-12-08T12:00:00Z')
const AFTER = new Date('2026-12-13T12:00:00Z')
const pool = { lock_at: '2026-12-12T17:00:00+00:00', lock_at_override: false }

const swap = (home: TeamSnap | null, away: TeamSnap | null): PendingChange =>
  ({ kind: 'team_change', home_team: home, away_team: away, detected_at: '2026-12-07T00:00:00.000Z' })
const canceled: PendingChange = { kind: 'canceled', detected_at: '2026-12-07T00:00:00.000Z' }

const row = (over: Partial<BowlGameRow> = {}): BowlGameRow => ({
  id: 'g1', bowl_pool_id: 'bp-1', name: 'Some Bowl', round: 'bowl', bracket_slot: null, espn_event_id: 'e1',
  kickoff_at: '2026-12-12T17:00:00+00:00', kickoff_tbd: false, home_team: team('10') as never, away_team: team('20') as never,
  home_score: null, away_score: null, status: 'scheduled', period: null, clock: null, odds_details: null, odds_provider: null,
  included: true, voided: false, void_reason: null, pending_change: null, reopened_at: null, last_synced_at: null,
  ...over,
} as BowlGameRow)
const withPending = (p: PendingChange, over: Partial<BowlGameRow> = {}) => row({ pending_change: p as never, ...over })

const confirm = (g: BowlGameRow, seen: unknown, now = NOW, games: BowlGameRow[] = [g], p = pool) =>
  planConfirmChange({ pool: p, games, gameId: g.id, seen, now })

describe('seenOf', () => {
  it('names the new team ids, or null for TBD', () => {
    expect(seenOf(swap(team('10'), null))).toEqual({ kind: 'team_change', home: '10', away: null })
    expect(seenOf(canceled)).toEqual({ kind: 'canceled' })
  })
})

describe('planConfirmChange: refusals', () => {
  it('404s an unknown game', () => {
    expect(planConfirmChange({ pool, games: [row()], gameId: 'zzz', seen: {}, now: NOW })).toEqual({ ok: false, status: 404, error: 'Game not found' })
  })
  it('409s when nothing is pending', () => {
    expect(confirm(row(), { kind: 'canceled' })).toEqual({ ok: false, status: 409, error: NOTHING_PENDING_ERROR })
  })
  it('409s when seen names different teams than the pending change', () => {
    const g = withPending(swap(team('10'), team('30')))
    expect(confirm(g, { kind: 'team_change', home: '10', away: '31' })).toEqual({ ok: false, status: 409, error: CHANGED_AGAIN_ERROR })
  })
  it('409s for seen of the wrong kind, null or a string', () => {
    const g = withPending(swap(team('10'), team('30')))
    for (const seen of [{ kind: 'canceled' }, null, 'canceled', undefined, [], 7]) {
      expect(confirm(g, seen)).toEqual({ ok: false, status: 409, error: CHANGED_AGAIN_ERROR })
    }
    expect(confirm(withPending(canceled), { kind: 'team_change', home: null, away: null })).toEqual({ ok: false, status: 409, error: CHANGED_AGAIN_ERROR })
  })
})

describe('planConfirmChange: a team change on a bowl', () => {
  it('before the lock: patches the teams, reopens the game, deletes picks for the departed team first', () => {
    const g = withPending(swap(team('10'), team('30')))
    expect(confirm(g, seenOf(swap(team('10'), team('30'))))).toEqual({
      ok: true,
      patch: { home_team: team('10'), away_team: team('30'), pending_change: null, reopened_at: NOW.toISOString() },
      clearPicks: { teamIds: ['20'] },
      clearFirst: true,
      lockAt: undefined,
    })
  })
  it('a full swap clears both stored ids', () => {
    const p = swap(team('30'), team('40'))
    expect(confirm(withPending(p), seenOf(p))).toMatchObject({ ok: true, clearPicks: { teamIds: ['10', '20'] }, clearFirst: true })
  })
  it('a swap to a TBD side before the lock is refused', () => {
    const p = swap(team('10'), null)
    expect(confirm(withPending(p), seenOf(p))).toEqual({ ok: false, status: 409, error: TEAMS_NOT_KNOWN_ERROR })
  })
  it('after the lock: voids it, leaving the teams as they are, deleting nothing', () => {
    const p = swap(team('10'), team('30'))
    expect(confirm(withPending(p), seenOf(p), AFTER)).toEqual({
      ok: true,
      patch: { voided: true, void_reason: VOID_REASON_TEAMS, pending_change: null },
      clearPicks: 'none', clearFirst: false, lockAt: undefined,
    })
  })
  it('after the lock a swap to a TBD side is still just a void', () => {
    const p = swap(team('10'), null)
    expect(confirm(withPending(p), seenOf(p), AFTER)).toMatchObject({ ok: true, patch: { voided: true } })
  })
})

describe('planConfirmChange: a team change on a playoff row', () => {
  const p = swap(team('10'), team('30'))
  const g = withPending(p, { round: 'qf', bracket_slot: 'QFA' })
  const plan = {
    ok: true,
    patch: { home_team: team('10'), away_team: team('30'), pending_change: null },
    clearPicks: 'none', clearFirst: false, lockAt: undefined,
  }
  it('takes the new teams before the lock and deletes nothing', () => expect(confirm(g, seenOf(p))).toEqual(plan))
  it('does the same after the lock', () => expect(confirm(g, seenOf(p), AFTER)).toEqual(plan))
})

describe('planConfirmChange: a cancellation', () => {
  const seen = { kind: 'canceled' }
  it('a bowl before the lock is dropped, its picks deleted after the patch, and the lock recomputed', () => {
    const first = withPending(canceled, { id: 'a', kickoff_at: '2026-12-12T17:00:00+00:00' })
    const next = row({ id: 'b', kickoff_at: '2026-12-15T22:30:00+00:00' })
    expect(confirm(first, seen, NOW, [first, next])).toEqual({
      ok: true,
      patch: { included: false, pending_change: null },
      clearPicks: 'all', clearFirst: false, lockAt: '2026-12-15T22:30:00+00:00',
    })
  })
  it('leaves lockAt undefined under an override', () => {
    const first = withPending(canceled, { id: 'a' })
    expect(confirm(first, seen, NOW, [first, row({ id: 'b', kickoff_at: '2026-12-15T22:30:00+00:00' })], { ...pool, lock_at_override: true }))
      .toMatchObject({ ok: true, lockAt: undefined })
  })
  it('a bowl after the lock is voided as Canceled', () => {
    expect(confirm(withPending(canceled), seen, AFTER)).toEqual({
      ok: true,
      patch: { voided: true, void_reason: VOID_REASON_CANCELED, pending_change: null },
      clearPicks: 'none', clearFirst: false, lockAt: undefined,
    })
  })
  it('a playoff row is refused before and after the lock', () => {
    const g = withPending(canceled, { round: 'sf', bracket_slot: 'SFA' })
    for (const now of [NOW, AFTER]) expect(confirm(g, seen, now)).toEqual({ ok: false, status: 409, error: PLAYOFF_CANCEL_ERROR })
  })
})

describe('planVoid', () => {
  const v = (reason: unknown, now = AFTER, g = row()) => planVoid({ pool, games: [g], gameId: g.id, reason, now })
  it('is refused before the lock', () => {
    expect(v('Lightning', NOW)).toEqual({ ok: false, status: 409, error: VOID_BEFORE_LOCK_ERROR })
  })
  it('refuses a playoff row and an unknown game', () => {
    expect(v('Lightning', AFTER, row({ round: 'final' }))).toEqual({ ok: false, status: 400, error: 'Only bowl games can be voided' })
    expect(planVoid({ pool, games: [row()], gameId: 'zzz', reason: 'Lightning', now: AFTER })).toMatchObject({ ok: false, status: 404 })
  })
  it('refuses reasons that are too short, too long or not text', () => {
    for (const r of ['', 'no', 'x'.repeat(121), null, 12]) {
      expect(v(r)).toEqual({ ok: false, status: 400, error: VOID_REASON_ERROR })
    }
    expect(v('x'.repeat(120))).toMatchObject({ ok: true })
  })
  it('normalizes the reason and clears any pending change', () => {
    expect(v('  Lightning,\n no result ')).toEqual({
      ok: true,
      patch: { voided: true, void_reason: 'Lightning, no result', pending_change: null },
      clearPicks: 'none', clearFirst: false, lockAt: undefined,
    })
  })
})

describe('planUnvoid', () => {
  it('is refused for a row that is not voided', () => {
    expect(planUnvoid({ pool, games: [row()], gameId: 'g1', now: AFTER })).toEqual({ ok: false, status: 409, error: "That game isn't voided." })
  })
  it('is refused before the lock', () => {
    expect(planUnvoid({ pool, games: [row({ voided: true })], gameId: 'g1', now: NOW })).toMatchObject({ ok: false, status: 409 })
  })
  it('clears the void after the lock', () => {
    expect(planUnvoid({ pool, games: [row({ voided: true, void_reason: 'Canceled' })], gameId: 'g1', now: AFTER })).toEqual({
      ok: true, patch: { voided: false, void_reason: null }, clearPicks: 'none', clearFirst: false, lockAt: undefined,
    })
  })
})
