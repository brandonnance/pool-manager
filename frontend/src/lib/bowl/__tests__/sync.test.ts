import { describe, it, expect, vi, afterEach } from 'vitest'
import { extractSeeds } from '../espn'
import { planSync, shouldLazySync } from '../sync'
import { syncBowlPool, lazySyncBowlPool } from '../server'
import fx25 from './fixtures/espn-postseason-2025-final.json'
import { y25, y26, NOW, pool, apply, rows2025, recordingAdmin } from './helpers'

const someRow = rows2025[0]

describe('planSync', () => {
  it('first sync before selection (2026)', () => {
    const plan = planSync(pool({ season_year: 2026 }), [], y26, NOW)
    expect(plan.inserts).toHaveLength(48) // 37 bowls + 11 slot rows
    expect(plan.inserts.filter(r => r.bracket_slot)).toHaveLength(11)
    expect(plan.inserts.find(r => r.bracket_slot === 'F')).toMatchObject({ espn_event_id: '401874322' })
    expect(plan.inserts.filter(r => r.bracket_slot && r.bracket_slot !== 'F').every(r => r.espn_event_id == null)).toBe(true)
    expect(plan.seeds).toBeNull() // {} equals {}
    expect(plan.lockAt).toBe('2026-12-12T17:00:00.000Z')
  })
  it('first sync with a full bracket (2025) attaches every slot', () => {
    const bySlot = Object.fromEntries(planSync(pool(), [], y25, NOW).inserts.filter(r => r.bracket_slot).map(r => [r.bracket_slot, r.espn_event_id]))
    expect(bySlot).toEqual({ R1A:'401779840', R1B:'401779841', R1C:'401779842', R1D:'401779843',
      QFA:'401769072', QFB:'401769070', QFC:'401769073', QFD:'401769071', SFA:'401769074', SFB:'401769075', F:'401769076' })
  })
  it('second identical sync changes no teams and inserts nothing', () => {
    const first = planSync(pool(), [], y25, NOW)
    expect(first.seeds).toEqual(extractSeeds(y25)); expect(first.lockAt).not.toBeNull()
    const rows = apply(first, [])
    const again = planSync(pool({ playoff_seeds: first.seeds as never, lock_at: first.lockAt }), rows, y25, NOW)
    expect(again.inserts).toHaveLength(0)
    expect(again.updates.every(u => u.patch.pending_change == null)).toBe(true)
    expect(again.seeds).toBeNull(); expect(again.lockAt).toBeNull() // the pool already holds both
  })
  it('TBD → known fills in; known → different is held as pending', () => {
    const rows = apply(planSync(pool(), [], y25, NOW), [])
    const g = rows.find(r => r.espn_event_id === '401778319')! // Pop-Tarts: GT (away) v BYU (home)
    const tbd = rows.map(r => r.id === g.id ? { ...r, away_team: null } : r)
    expect(planSync(pool(), tbd, y25, NOW).updates.find(u => u.id === g.id)!.patch.away_team).toMatchObject({ abbr: 'GT' })
    const swapped = rows.map(r => r.id === g.id ? { ...r, away_team: { id: '999', abbr: 'XXX', name: 'Other', rank: null, logo: null } } : r)
    const u = planSync(pool(), swapped, y25, NOW).updates.find(u => u.id === g.id)!
    expect(u.patch.away_team).toBeUndefined(); expect(u.patch.home_team).toBeUndefined()
    expect(u.patch.pending_change).toMatchObject({ kind: 'team_change', away_team: { abbr: 'GT' } })
    expect(u.patch.home_score).toBe(25) // scores still sync
  })
  it('canceled is held as pending; a known line survives a sync without one', () => {
    const rows = apply(planSync(pool(), [], y25, NOW), []).map(r => ({ ...r, odds_details: 'BYU -3', odds_provider: 'DraftKings' }))
    const canceled = y25.map(g => g.espn_event_id === '401778319' ? { ...g, canceled: true } : g)
    const u = planSync(pool(), rows, canceled, NOW).updates.find(u => u.id === rows.find(r => r.espn_event_id === '401778319')!.id)!
    expect(u.patch.pending_change).toMatchObject({ kind: 'canceled' })
    expect('odds_details' in u.patch).toBe(false)
  })
  it('lock ignores excluded games and respects the override', () => {
    const rows = apply(planSync(pool({ season_year: 2026 }), [], y26, NOW), [])
    const dropped = rows.map(r => r.espn_event_id === '401874421' ? { ...r, included: false } : r) // Celebration Bowl
    expect(planSync(pool({ season_year: 2026 }), dropped, y26, NOW).lockAt).toBe('2026-12-15T22:30:00.000Z')
    expect(planSync(pool({ season_year: 2026, lock_at_override: true }), dropped, y26, NOW).lockAt).toBeNull()
    expect(planSync(pool({ season_year: 2026, lock_at: '2026-12-12T17:00:00+00:00' }), rows, y26, NOW).lockAt).toBeNull() // same instant, Postgres spelling
  })
})

describe('insert shape', () => {
  it.each([['2026', pool({ season_year: 2026 }), y26], ['2025', pool(), y25]] as const)(
    '%s first sync: every insert carries the same keys',
    (_label, p, mapped) => {
      const { inserts } = planSync(p, [], mapped, NOW)
      const keySets = new Set(inserts.map(r => Object.keys(r).sort().join(',')))
      expect(keySets.size).toBe(1)
      expect(inserts.every(r => r.included != null && r.kickoff_tbd != null && r.status != null)).toBe(true)
    },
  )
})

describe('syncBowlPool', () => {
  afterEach(() => vi.restoreAllMocks())
  it('a database error is reported by its message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const message = 'relation "bowl_games" does not exist'
    const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: [], gamesError: { message } })
    const r2 = await syncBowlPool(stub as never, 'p1', { fetch: async () => ({ events: fx25.events }) })
    expect(r2).toEqual({ ok: false, error: message })
    expect(stub.writes.at(-1)).toEqual({ table: 'bowl_pools', op: 'update', values: { last_sync_error: message } })
  })
  it('ESPN failure touches nothing but the error field', async () => {
    const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: [someRow] })
    const r = await syncBowlPool(stub as never, 'p1', { fetch: async () => { throw new Error('ESPN 503 Service Unavailable') } })
    expect(r).toEqual({ ok: false, error: 'ESPN 503 Service Unavailable' })
    expect(stub.writes).toEqual([{ table: 'bowl_pools', op: 'update', values: { last_sync_error: 'ESPN 503 Service Unavailable' } }])
  })
  it('an empty ESPN response is a failure, not a wipe', async () => {
    const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: [someRow] })
    const r = await syncBowlPool(stub as never, 'p1', { fetch: async () => ({ events: [] }) })
    expect(r.ok).toBe(false); expect(stub.writes.every(w => w.table === 'bowl_pools')).toBe(true)
  })
  it('shouldLazySync', () => {
    const at = (min: number) => new Date(Date.parse('2026-12-08T12:00:00Z') + min * 60_000)
    expect(shouldLazySync({ last_synced_at: null }, at(0))).toBe(false) // the commissioner runs the first sync
    expect(shouldLazySync({ last_synced_at: '2026-12-08T12:00:00+00:00' }, at(14))).toBe(false)
    expect(shouldLazySync({ last_synced_at: '2026-12-08T12:00:00+00:00' }, at(16))).toBe(true)
  })
  it('a request that loses the claim never calls ESPN', async () => {
    const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: [someRow], claimWins: false }) // the conditional update returns no row
    let fetched = 0
    expect(await lazySyncBowlPool(stub as never, 'p1', { fetch: async () => { fetched++; return { events: [] } } })).toBe(false)
    expect(fetched).toBe(0)
  })
})
