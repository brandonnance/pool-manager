import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireBowlCommissioner, syncBowlPool, SYNC_BUSY_ERROR, type BowlCommissionerCheck } from '@/lib/bowl/server'
import { sendConfirmation, sendRepickNotice, REPICK_SEND_BUDGET_MS, REPICK_REMIND_COOLDOWN_MS } from '@/lib/bowl/send'
import { whoWrites } from '@/lib/supabase/__tests__/who-writes'
import { placeholderSlotRows, pool25, recordingAdmin, rows2025 } from '@/lib/bowl/__tests__/helpers'
import fx26 from '@/lib/bowl/__tests__/fixtures/espn-postseason-2026-tbd.json'
import { MATCH_ERRORS } from '@/lib/bowl/slot-match'
import { asSeeds, detachedSlotPatch, type BowlGameRow } from '@/lib/bowl/sync'
import type { TeamSnap } from '@/lib/bowl/bracket'
import { POST as syncPOST, maxDuration as syncMaxDuration } from '../sync/route'
import { POST as settingsPOST, maxDuration as settingsMaxDuration } from '../settings/route'
import { EMAIL_IN_USE_ERROR } from '@/lib/bowl/entrant-admin'
import { NOT_OVER_ERROR } from '@/lib/bowl/entry-rules'
import { POST as entrantsPOST, maxDuration as entrantsMaxDuration } from '../entrants/route'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/bowl/server', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/bowl/server')>()),
  requireBowlCommissioner: vi.fn(),
  syncBowlPool: vi.fn(),
}))
vi.mock('@/lib/bowl/send', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/bowl/send')>()),
  sendConfirmation: vi.fn(),
  sendRepickNotice: vi.fn(),
}))

const check = vi.mocked(requireBowlCommissioner)
const sync = vi.mocked(syncBowlPool)
const send = vi.mocked(sendConfirmation)
const notice = vi.mocked(sendRepickNotice)

/** An admin client that fails the test if any table is touched. */
const untouchable = () => ({
  from: vi.fn(() => { throw new Error('the database was used before the commissioner check passed') }),
  rpc: vi.fn(() => { throw new Error('the database was used before the commissioner check passed') }),
})
let admin: ReturnType<typeof untouchable>

const post = (url: string, body: unknown, raw = false) =>
  new NextRequest(`http://localhost${url}`, {
    method: 'POST',
    body: raw ? String(body) : JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })

const allowed: BowlCommissionerCheck = {
  ok: true, userId: 'user-1', bowlPool: pool25, pool: { id: 'pool-1', org_id: 'org-1', name: 'Office Bowls', status: 'open' },
}

beforeEach(() => {
  vi.clearAllMocks()
  admin = untouchable()
  vi.mocked(createAdminClient).mockReturnValue(admin as never)
})

const requests: Array<[string, (r: NextRequest) => Promise<Response>, string, Record<string, unknown>]> = [
  ['sync', syncPOST, '/api/bowl/sync', {}],
  ['settings set_included', settingsPOST, '/api/bowl/settings', { action: 'set_included', gameId: 'g-1', included: false }],
  ['settings confirm_change', settingsPOST, '/api/bowl/settings', { action: 'confirm_change', gameId: 'g-1', seen: { kind: 'canceled' } }],
  ['settings void_game', settingsPOST, '/api/bowl/settings', { action: 'void_game', gameId: 'g-1', reason: 'Lightning' }],
  ['settings unvoid_game', settingsPOST, '/api/bowl/settings', { action: 'unvoid_game', gameId: 'g-1' }],
  ['settings set_seeds', settingsPOST, '/api/bowl/settings', { action: 'set_seeds', seeds: {} }],
  ['settings confirm_seeds', settingsPOST, '/api/bowl/settings', { action: 'confirm_seeds', seeds: {} }],
  ['settings open_entries', settingsPOST, '/api/bowl/settings', { action: 'open_entries' }],
  ['settings close_entries', settingsPOST, '/api/bowl/settings', { action: 'close_entries' }],
  ['settings set_allow_edits', settingsPOST, '/api/bowl/settings', { action: 'set_allow_edits', value: true }],
  ['settings slot_options', settingsPOST, '/api/bowl/settings', { action: 'slot_options', gameId: 'slot-SFA' }],
  ['settings match_slot', settingsPOST, '/api/bowl/settings', { action: 'match_slot', gameId: 'slot-SFA', espnEventId: '401874300' }],
  ['settings unmatch_slot', settingsPOST, '/api/bowl/settings', { action: 'unmatch_slot', gameId: 'slot-SFA' }],
  ['settings finish_pool', settingsPOST, '/api/bowl/settings', { action: 'finish_pool' }],
  ['entrants resend', entrantsPOST, '/api/bowl/entrants', { action: 'resend', entrantId: 'en-1' }],
  ['entrants update_entrant', entrantsPOST, '/api/bowl/entrants', { action: 'update_entrant', entrantId: 'en-1', email: 'new@example.com' }],
  ['entrants remove_entry', entrantsPOST, '/api/bowl/entrants', { action: 'remove_entry', entryId: 'ey-1' }],
  ['entrants set_active', entrantsPOST, '/api/bowl/entrants', { action: 'set_active', entrantId: 'en-1', active: false }],
  ['entrants set_verified', entrantsPOST, '/api/bowl/entrants', { action: 'set_verified', entryId: 'ey-1', verified: true }],
  ['entrants notify_repick', entrantsPOST, '/api/bowl/entrants', { action: 'notify_repick', mode: 'new' }],
]

describe('commissioner routes check first and write nothing when refused', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  it.each(requests)('%s', async (_label, handler, url, rest) => {
    const espn = vi.fn(async () => { throw new Error('ESPN was called before the commissioner check passed') })
    vi.stubGlobal('fetch', espn)
    for (const refusal of [
      { ok: false, status: 401, error: 'Unauthorized' },
      { ok: false, status: 403, error: 'Commissioner access required' },
      { ok: false, status: 404, error: 'Pool not found' },
    ] as const) {
      check.mockResolvedValueOnce(refusal)
      const res = await handler(post(url, { bowlPoolId: 'bp-1', ...rest }))
      expect(res.status).toBe(refusal.status)
      expect(await res.json()).toEqual({ error: refusal.error })
    }
    expect(check).toHaveBeenCalledTimes(3)
    expect(check).toHaveBeenCalledWith(admin, 'bp-1')
    expect(admin.from).not.toHaveBeenCalled()
    expect(admin.rpc).not.toHaveBeenCalled()
    expect(sync).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(notice).not.toHaveBeenCalled()
    expect(espn).not.toHaveBeenCalled()
  })
})

describe('POST /api/bowl/sync', () => {
  it('has 30 seconds, for a slow ESPN', () => {
    expect(syncMaxDuration).toBe(30)
  })

  it('answers 400, not 500, for a JSON null, a non-object or a missing pool id, without checking anyone', async () => {
    for (const req of [post('/api/bowl/sync', 'null', true), post('/api/bowl/sync', '[1]', true), post('/api/bowl/sync', '{', true), post('/api/bowl/sync', {})]) {
      const res = await syncPOST(req)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'bowlPoolId required' })
    }
    expect(check).not.toHaveBeenCalled()
  })

  /** A pool whose sync claim was taken `s` seconds ago (null: never). */
  const claimedAgo = (s: number | null) => recordingAdmin({
    pool: { ...pool25, sync_claimed_at: s === null ? null : new Date(Date.now() - s * 1000).toISOString() }, games: [],
  })
  const runSync = async (fake: unknown) => {
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce(allowed)
    return syncPOST(post('/api/bowl/sync', { bowlPoolId: 'bp-1' }))
  }

  it('runs the sync once the check passes, after taking the claim', async () => {
    const fake = claimedAgo(null)
    sync.mockImplementationOnce(async () => {
      fake.writes.push({ table: 'SYNC', op: 'update', values: null, where: {} })
      return { ok: true, games: 46, pending: 0 }
    })
    const res = await runSync(fake)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, games: 46, pending: 0 })
    expect(sync).toHaveBeenCalledWith(fake, 'bp-1')
    expect(fake.writes).toEqual([
      { table: 'bowl_pools', op: 'update', values: { sync_claimed_at: expect.any(String) }, where: { id: 'bp-1' } },
      { table: 'SYNC', op: 'update', values: null, where: {} },
    ])
  })

  it('POST /api/bowl/sync answers 409 with SYNC_BUSY_ERROR while another sync holds the claim, and syncs when it is free', async () => {
    const busy = await runSync(claimedAgo(5))
    expect(busy.status).toBe(409)
    expect(await busy.json()).toEqual({ error: SYNC_BUSY_ERROR })
    expect(SYNC_BUSY_ERROR).toBe('ESPN is already being checked. Try again in a few seconds.')
    expect(sync).not.toHaveBeenCalled()

    // Older than the button's 15 seconds, though a page load would still wait for its 60.
    sync.mockResolvedValueOnce({ ok: true, games: 46, pending: 0 })
    const free = claimedAgo(20)
    const res = await runSync(free)
    expect(res.status).toBe(200)
    expect(sync).toHaveBeenCalledWith(free, 'bp-1')
  })

  it('answers 500 and does not sync when the claim cannot be taken', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const b = { update: () => b, eq: () => b, or: () => b, select: () => b, maybeSingle: async () => ({ data: null, error: { message: 'db down' } }) }
    const res = await runSync({ from: () => b })
    spy.mockRestore()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Sync failed' })
    expect(sync).not.toHaveBeenCalled()
  })
})

describe('POST /api/bowl/entrants', () => {
  it('has 30 seconds, since the email alone may wait 8', () => {
    expect(entrantsMaxDuration).toBe(30)
  })

  it('answers a resend with whether it went out, and never the token or the address', async () => {
    const token = 'f'.repeat(48)
    const tables: Record<string, unknown> = {
      bowl_entrants: { id: 'en-1', confirmation_sent_at: null, access_token: token, email: 'pat@example.com' },
      bowl_entries: { id: 'ey-1', entry_name: 'Pat Picks', tiebreaker: 52 },
      bowl_picks: [],
      bowl_games: rows2025,
    }
    const reader = {
      from: vi.fn((table: string) => {
        const b = {
          select: () => b, eq: () => b, order: () => b, limit: () => b,
          maybeSingle: async () => ({ data: tables[table], error: null }),
          then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: tables[table], error: null }).then(resolve),
        }
        return b
      }),
    }
    vi.mocked(createAdminClient).mockReturnValue(reader as never)
    check.mockResolvedValueOnce(allowed)
    send.mockResolvedValueOnce(true)

    const res = await entrantsPOST(post('/api/bowl/entrants', { bowlPoolId: 'bp-1', action: 'resend', entrantId: 'en-1' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ success: true, emailed: true })
    expect(JSON.stringify(body)).not.toContain(token)
    expect(send).toHaveBeenCalledWith(reader, 'en-1', expect.objectContaining({ entryName: 'Pat Picks' }), pool25.public_slug)
  })
})

/** A fake of the calls the settings route makes: reads return `tables`, writes are recorded. */
function settingsAdmin(opts: { games?: unknown[]; entryCount: number | null; confirmMatches?: boolean; failGames?: boolean }) {
  const writes: Array<{ table: string; values: unknown; where: Record<string, unknown> }> = []
  return {
    writes,
    from(table: string) {
      let op: 'select' | 'update' = 'select'
      let values: unknown
      const where: Record<string, unknown> = {}
      const b = {
        select() { return b },
        update(v: unknown) { op = 'update'; values = v; return b },
        eq(col: string, val: unknown) { where[col] = val; return b },
        maybeSingle: async () => {
          writes.push({ table, values, where })
          return { data: opts.confirmMatches === false ? null : { id: 'bp-1' }, error: null }
        },
        then(resolve: (v: unknown) => unknown) {
          if (op === 'update') writes.push({ table, values, where })
          const res = op === 'update'
            ? { error: opts.failGames && table === 'bowl_games' ? { message: 'db down' } : null }
            : table === 'bowl_entries'
              ? { count: opts.entryCount, error: null }
              : { data: opts.games ?? [], error: null }
          return Promise.resolve(res).then(resolve)
        },
      }
      return b
    },
  }
}

describe('POST /api/bowl/settings: an unknown entry count is treated as having entries', () => {
  it('set_seeds is refused as locked', async () => {
    const fake = settingsAdmin({ games: rows2025, entryCount: null })
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ...allowed, bowlPool: { ...pool25, entries_open: false } })
    const res = await settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', action: 'set_seeds', seeds: {} }))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Seeds are locked once entries are in.' })
    expect(fake.writes).toEqual([])
  })
  it('set_included drop deletes the game\'s picks, as if entries existed', async () => {
    const bowl = rows2025.find(r => r.round === 'bowl')!
    const fake = gameAdmin({ games: [bowl], entryCount: null })
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ...allowed, bowlPool: { ...pool25, entries_open: false, lock_at: null } })
    const res = await settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', action: 'set_included', gameId: bowl.id, included: false }))
    expect(res.status).toBe(200)
    expect(fake.calls.map(c => c.op + ' ' + c.table)).toEqual(['update bowl_games', 'delete bowl_picks', 'update bowl_pools'])
  })
})

describe('POST /api/bowl/settings set_seeds re-matches the playoff games', () => {
  const seeds = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), (pool25.playoff_seeds as Record<string, { id: string }>)[String(i + 1)].id]))
  const closed = { ...pool25, entries_open: false }
  const run = async (fake: ReturnType<typeof settingsAdmin>) => {
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ...allowed, bowlPool: closed })
    return settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', action: 'set_seeds', seeds }))
  }
  const playoffPatches = (fake: ReturnType<typeof settingsAdmin>) => fake.writes.filter(w => w.table === 'bowl_games')

  it('writes the seeds, then detaches each playoff round of this pool only (no bowl row), then syncs', async () => {
    const fake = settingsAdmin({ games: rows2025, entryCount: 0 })
    sync.mockImplementationOnce(async () => {
      fake.writes.push({ table: 'SYNC', values: null, where: {} })
      return { ok: true, games: 40, pending: 0 }
    })
    const res = await run(fake)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, synced: true })
    expect(fake.writes.map(w => w.table)).toEqual(['bowl_pools', 'bowl_games', 'bowl_games', 'bowl_games', 'bowl_games', 'SYNC'])
    expect(playoffPatches(fake).map(w => w.where)).toEqual([
      { bowl_pool_id: 'bp-1', round: 'r1' },
      { bowl_pool_id: 'bp-1', round: 'qf' },
      { bowl_pool_id: 'bp-1', round: 'sf' },
      { bowl_pool_id: 'bp-1', round: 'final' },
    ])
    expect(playoffPatches(fake).map(w => (w.values as { name: string }).name)).toEqual(['First Round', 'Quarterfinal', 'Semifinal', 'National Championship'])
    expect(playoffPatches(fake).every(w => (w.values as { espn_event_id: null }).espn_event_id === null)).toBe(true)
    expect(sync).toHaveBeenCalledWith(fake, 'bp-1')
  })

  it('the seeds are the commissioner in the change history; resetting the games they move is the site', async () => {
    const { writes, clientFor } = whoWrites(() => settingsAdmin({ games: rows2025, entryCount: 0 }))
    vi.mocked(createAdminClient).mockImplementation(clientFor as never)
    check.mockResolvedValueOnce({ ...allowed, bowlPool: closed })
    sync.mockResolvedValueOnce({ ok: true, games: 40, pending: 0 })
    await settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', action: 'set_seeds', seeds }))
    expect(writes).toEqual(['user-1: update bowl_pools', ...Array(4).fill('site: update bowl_games')])
  })
  it('a failed sync still answers success with synced: false', async () => {
    const fake = settingsAdmin({ games: rows2025, entryCount: 0 })
    sync.mockResolvedValueOnce({ ok: false, error: 'ESPN down' })
    const res = await run(fake)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, synced: false })
  })
  it('a sync that throws still answers success with synced: false', async () => {
    const fake = settingsAdmin({ games: rows2025, entryCount: 0 })
    sync.mockRejectedValueOnce(new Error('boom'))
    const res = await run(fake)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, synced: false })
  })
  it('a failed detach answers 500 saying the seeds are saved, and does not sync', async () => {
    const fake = settingsAdmin({ games: rows2025, entryCount: 0, failGames: true })
    const res = await run(fake)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Seeds saved, but the playoff games could not be reset. Press Check scores now.' })
    expect(sync).not.toHaveBeenCalled()
  })
})

describe('POST /api/bowl/settings confirm_seeds', () => {
  const shown = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), (pool25.playoff_seeds as Record<string, { id: string }>)[String(i + 1)].id]))
  const unconfirmed = { ...pool25, seeds_confirmed: false }

  it('writes the checked seeds together with the confirmation, only while still unconfirmed', async () => {
    const fake = settingsAdmin({ entryCount: 0 })
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ...allowed, bowlPool: unconfirmed })
    const res = await settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', action: 'confirm_seeds', seeds: shown }))
    expect(res.status).toBe(200)
    expect(fake.writes).toEqual([
      { table: 'bowl_pools', values: { playoff_seeds: pool25.playoff_seeds, seeds_confirmed: true }, where: { id: 'bp-1', seeds_confirmed: false } },
    ])
  })
  it('answers 409 and confirms nothing when the write matches no row', async () => {
    const fake = settingsAdmin({ entryCount: 0, confirmMatches: false })
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ...allowed, bowlPool: unconfirmed })
    const res = await settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', action: 'confirm_seeds', seeds: shown }))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'The seeds changed while you were confirming. Check them and confirm again.' })
  })
})

/** A fake that records every write and delete in order. `failOn` makes that call return an error. */
type Call = { op: 'update' | 'delete'; table: string; values?: unknown; where: Record<string, unknown> }
function gameAdmin(opts: { games?: unknown[]; entryCount: number | null; failOn?: Array<'update bowl_games' | 'delete bowl_picks'> }) {
  const calls: Call[] = []
  return {
    calls,
    from(table: string) {
      let op: 'select' | 'update' | 'delete' = 'select'
      let values: unknown
      const where: Record<string, unknown> = {}
      const b = {
        select() { return b },
        update(v: unknown) { op = 'update'; values = v; return b },
        delete() { op = 'delete'; return b },
        eq(col: string, val: unknown) { where[col] = val; return b },
        then(resolve: (v: unknown) => unknown) {
          if (op === 'select') {
            return Promise.resolve(table === 'bowl_entries' ? { count: opts.entryCount, error: null } : { data: opts.games ?? [], error: null }).then(resolve)
          }
          calls.push({ op, table, ...(op === 'update' ? { values } : {}), where })
          const failed = opts.failOn?.includes(`${op} ${table}` as never)
          return Promise.resolve({ error: failed ? { message: 'db down' } : null }).then(resolve)
        },
      }
      return b
    },
  }
}

describe('POST /api/bowl/settings: games with entries in', () => {
  const T = (id: string) => ({ id, abbr: id, name: `Team ${id}`, rank: null, logo: null })
  const bowl = (over: Record<string, unknown> = {}) => ({ ...rows2025.find(r => r.round === 'bowl')!, id: 'g-1', included: true, voided: false, ...over })
  const swapped = bowl({
    home_team: T('10'), away_team: T('20'), kickoff_at: '2026-12-12T17:00:00+00:00',
    pending_change: { kind: 'team_change', home_team: T('10'), away_team: T('30'), detected_at: '2026-12-07T00:00:00.000Z' },
  })
  const seenSwap = { kind: 'team_change', home: '10', away: '30' }
  const unlocked = { ...pool25, lock_at: '2099-01-01T00:00:00.000Z' }
  const run = async (fake: ReturnType<typeof gameAdmin>, body: Record<string, unknown>, bowlPool: unknown = unlocked) => {
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ...allowed, bowlPool: bowlPool as never })
    return settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', ...body }))
  }

  it('confirm_change on a swap deletes the departed team\'s picks first, then patches the row', async () => {
    const fake = gameAdmin({ games: [swapped], entryCount: 5 })
    const res = await run(fake, { action: 'confirm_change', gameId: 'g-1', seen: seenSwap })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(fake.calls).toEqual([
      { op: 'delete', table: 'bowl_picks', where: { game_id: 'g-1', team_id: '20' } },
      { op: 'update', table: 'bowl_games', values: expect.objectContaining({ pending_change: null, home_team: T('10'), away_team: T('30'), reopened_at: expect.any(String) }), where: { id: 'g-1', bowl_pool_id: 'bp-1' } },
    ])
  })
  it('confirm_change answers an error when the row patch fails, after the picks went', async () => {
    const fake = gameAdmin({ games: [swapped], entryCount: 5, failOn: ['update bowl_games'] })
    const res = await run(fake, { action: 'confirm_change', gameId: 'g-1', seen: seenSwap })
    expect(res.status).toBe(500)
    expect(await res.json()).toHaveProperty('error')
    expect(fake.calls.map(c => c.op)).toEqual(['delete', 'update'])
  })
  it('confirm_change answers an error and patches nothing when the pick delete fails', async () => {
    const fake = gameAdmin({ games: [swapped], entryCount: 5, failOn: ['delete bowl_picks'] })
    const res = await run(fake, { action: 'confirm_change', gameId: 'g-1', seen: seenSwap })
    expect(res.status).toBe(500)
    expect(fake.calls.map(c => c.op)).toEqual(['delete'])
  })
  it('confirm_change with a stale seen is 409 and writes nothing', async () => {
    const fake = gameAdmin({ games: [swapped], entryCount: 5 })
    const res = await run(fake, { action: 'confirm_change', gameId: 'g-1', seen: { kind: 'team_change', home: '10', away: '31' } })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'This changed again. Look at it and confirm again.' })
    expect(fake.calls).toEqual([])
  })
  it('a canceled bowl before the lock is dropped, then its picks deleted, then the pool lock written', async () => {
    const canceled = bowl({ pending_change: { kind: 'canceled', detected_at: '2026-12-07T00:00:00.000Z' }, kickoff_at: '2026-12-12T17:00:00+00:00' })
    const next = bowl({ id: 'g-2', kickoff_at: '2026-12-15T22:30:00+00:00' })
    const fake = gameAdmin({ games: [canceled, next], entryCount: 5 })
    const res = await run(fake, { action: 'confirm_change', gameId: 'g-1', seen: { kind: 'canceled' } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, lockAt: '2026-12-15T22:30:00+00:00' })
    expect(fake.calls).toEqual([
      { op: 'update', table: 'bowl_games', values: { included: false, pending_change: null }, where: { id: 'g-1', bowl_pool_id: 'bp-1' } },
      { op: 'delete', table: 'bowl_picks', where: { game_id: 'g-1' } },
      { op: 'update', table: 'bowl_pools', values: { lock_at: '2026-12-15T22:30:00+00:00' }, where: { id: 'bp-1' } },
    ])
  })
  it('a failed pick delete after a drop still answers success', async () => {
    const canceled = bowl({ pending_change: { kind: 'canceled', detected_at: '2026-12-07T00:00:00.000Z' } })
    const fake = gameAdmin({ games: [canceled], entryCount: 5, failOn: ['delete bowl_picks'] })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await run(fake, { action: 'set_included', gameId: 'g-1', included: false })
    spy.mockRestore()
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ success: true })
  })
  it('void_game before the lock is 409 and writes nothing', async () => {
    const fake = gameAdmin({ games: [bowl()], entryCount: 5 })
    const res = await run(fake, { action: 'void_game', gameId: 'g-1', reason: 'Lightning' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Before the lock, drop the game instead.' })
    expect(fake.calls).toEqual([])
  })
  it('void_game after the lock patches the row and nothing else', async () => {
    const fake = gameAdmin({ games: [bowl()], entryCount: 5 })
    const res = await run(fake, { action: 'void_game', gameId: 'g-1', reason: ' Lightning ' }, { ...pool25, lock_at: '2020-01-01T00:00:00.000Z' })
    expect(res.status).toBe(200)
    expect(fake.calls).toEqual([
      { op: 'update', table: 'bowl_games', values: { voided: true, void_reason: 'Lightning', pending_change: null }, where: { id: 'g-1', bowl_pool_id: 'bp-1' } },
    ])
  })
  it('unvoid_game after the lock clears the void', async () => {
    const fake = gameAdmin({ games: [bowl({ voided: true, void_reason: 'Canceled' })], entryCount: 5 })
    const res = await run(fake, { action: 'unvoid_game', gameId: 'g-1' }, { ...pool25, lock_at: '2020-01-01T00:00:00.000Z' })
    expect(res.status).toBe(200)
    expect(fake.calls).toEqual([
      { op: 'update', table: 'bowl_games', values: { voided: false, void_reason: null }, where: { id: 'g-1', bowl_pool_id: 'bp-1' } },
    ])
  })
  it('set_included true with entries writes reopened_at', async () => {
    const fake = gameAdmin({ games: [bowl({ included: false, kickoff_at: '2099-01-01T00:00:00+00:00' })], entryCount: 116 })
    const res = await run(fake, { action: 'set_included', gameId: 'g-1', included: true }, { ...unlocked, lock_at_override: true, entries_open: true })
    expect(res.status).toBe(200)
    expect(fake.calls).toEqual([
      { op: 'update', table: 'bowl_games', values: { included: true, reopened_at: expect.any(String) }, where: { id: 'g-1', bowl_pool_id: 'bp-1' } },
    ])
  })
  it('set_included false with entries clears any held change, then deletes the game\'s picks after patching the row', async () => {
    const fake = gameAdmin({ games: [bowl()], entryCount: 116 })
    const res = await run(fake, { action: 'set_included', gameId: 'g-1', included: false }, { ...unlocked, lock_at_override: true, entries_open: true })
    expect(res.status).toBe(200)
    expect(fake.calls).toEqual([
      { op: 'update', table: 'bowl_games', values: { included: false, pending_change: null }, where: { id: 'g-1', bowl_pool_id: 'bp-1' } },
      { op: 'delete', table: 'bowl_picks', where: { game_id: 'g-1' } },
    ])
  })
  it('set_included to the state the game already has writes nothing and answers success', async () => {
    for (const [included, row] of [[true, bowl({ kickoff_at: '2099-01-01T00:00:00+00:00', reopened_at: '2026-12-07T00:00:00.000Z' })], [false, bowl({ included: false })]] as const) {
      const fake = gameAdmin({ games: [row], entryCount: 116 })
      const res = await run(fake, { action: 'set_included', gameId: 'g-1', included }, { ...unlocked, entries_open: true })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ success: true })
      expect(fake.calls).toEqual([])
    }
  })
  it('set_included is refused after the lock', async () => {
    const fake = gameAdmin({ games: [bowl()], entryCount: 116 })
    const res = await run(fake, { action: 'set_included', gameId: 'g-1', included: false }, { ...pool25, lock_at: '2020-01-01T00:00:00.000Z' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'The pool is locked. Void the game instead.' })
    expect(fake.calls).toEqual([])
  })
})

/**
 * A fake of the match calls: a read of bowl_games returns `games`; each write is recorded with its
 * `eq` and `is` filters and returns a row (`written`, default true) or `error`.
 */
function matchAdmin(opts: { games: BowlGameRow[]; written?: boolean; error?: { code?: string; message: string } }) {
  const writes: Array<{ table: string; values: unknown; eq: Record<string, unknown>; is: Record<string, unknown> }> = []
  const reads: string[] = []
  return {
    writes,
    reads,
    from(table: string) {
      let values: unknown
      const eq: Record<string, unknown> = {}
      const is: Record<string, unknown> = {}
      const b = {
        select() { return b },
        update(v: unknown) { values = v; return b },
        eq(col: string, val: unknown) { eq[col] = val; return b },
        is(col: string, val: unknown) { is[col] = val; return b },
        maybeSingle: async () => {
          writes.push({ table, values, eq, is })
          if (opts.error) return { data: null, error: opts.error }
          return { data: opts.written === false ? null : { id: eq.id }, error: null }
        },
        then(resolve: (v: unknown) => unknown) {
          reads.push(table)
          return Promise.resolve({ data: opts.games, error: null }).then(resolve)
        },
      }
      return b
    },
  }
}

describe('POST /api/bowl/settings: matching a playoff game by hand', () => {
  // 2026 before the semifinals have a team: ESPN lists Orange (401874300) and Sugar (401874301), no row holds either.
  const ORANGE = '401874300'
  const SUGAR = '401874301'
  const pool26 = { ...pool25, season_year: 2026 }
  const T = (id: string): TeamSnap => ({ id, abbr: id, name: `Team ${id}`, rank: null, logo: null })
  const withSfa = (over: Partial<BowlGameRow>) => placeholderSlotRows.map(r => (r.bracket_slot === 'SFA' ? ({ ...r, ...over } as BowlGameRow) : r))

  let espn: ReturnType<typeof vi.fn>
  const espnAnswers = () => {
    espn = vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', json: async () => ({ events: fx26.events }) }))
    vi.stubGlobal('fetch', espn)
  }
  const espnDown = () => {
    espn = vi.fn(async () => { throw new Error('fetch failed') })
    vi.stubGlobal('fetch', espn)
  }
  let quiet: ReturnType<typeof vi.spyOn>
  beforeEach(() => { quiet = vi.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => { vi.unstubAllGlobals(); quiet.mockRestore() })

  const run = async (fake: ReturnType<typeof matchAdmin>, body: Record<string, unknown>) => {
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ...allowed, bowlPool: pool26 })
    return settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', ...body }))
  }

  it('has 30 seconds, for a slow ESPN', () => {
    expect(settingsMaxDuration).toBe(30)
  })

  it('slot_options returns the options and answers 502 when ESPN fails', async () => {
    espnAnswers()
    const fake = matchAdmin({ games: placeholderSlotRows })
    const res = await run(fake, { action: 'slot_options', gameId: 'slot-SFA' })
    expect(res.status).toBe(200)
    const { options } = await res.json()
    expect(options.map((o: { espnEventId: string; teams: string[] }) => [o.espnEventId, o.teams])).toEqual([[ORANGE, []], [SUGAR, []]])
    expect(options[0]).toEqual({ espnEventId: ORANGE, name: 'Capital One Orange Bowl', kickoffAt: '2027-01-15T00:30:00.000Z', kickoffTbd: false, teams: [] })
    expect(String(espn.mock.calls[0][0])).toContain('dates=2026')
    expect(fake.writes).toEqual([])

    espnDown()
    const down = matchAdmin({ games: placeholderSlotRows })
    const failed = await run(down, { action: 'slot_options', gameId: 'slot-SFA' })
    expect(failed.status).toBe(502)
    expect(await failed.json()).toEqual({ error: MATCH_ERRORS.espnDown })
    expect(down.writes).toEqual([])
  })

  it('slot_options answers 404 for a game not in this pool', async () => {
    espnAnswers()
    const res = await run(matchAdmin({ games: placeholderSlotRows }), { action: 'slot_options', gameId: 'g-other' })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: MATCH_ERRORS.notFound })
  })

  it('match_slot writes the event id, syncs, and replies { success: true, synced: true }, asking ESPN once', async () => {
    espnAnswers()
    const fake = matchAdmin({ games: placeholderSlotRows })
    let deps: Parameters<typeof syncBowlPool>[2]
    sync.mockImplementationOnce(async (_admin, _id, d) => {
      deps = d
      fake.writes.push({ table: 'SYNC', values: null, eq: {}, is: {} })
      return { ok: true, games: 48, pending: 0 }
    })
    const res = await run(fake, { action: 'match_slot', gameId: 'slot-SFA', espnEventId: ORANGE })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, synced: true })
    expect(fake.writes).toEqual([
      { table: 'bowl_games', values: { espn_event_id: ORANGE }, eq: { id: 'slot-SFA', bowl_pool_id: 'bp-1' }, is: { espn_event_id: null } },
      { table: 'SYNC', values: null, eq: {}, is: {} },
    ])
    // The sync is handed the events the check already fetched, so ESPN is asked once.
    expect(sync).toHaveBeenCalledWith(fake, 'bp-1', { fetch: expect.any(Function) })
    expect((await deps!.fetch!(2026)).events).toEqual(fx26.events)
    expect(espn).toHaveBeenCalledTimes(1)
  })

  it('slot_options and match_slot answer 502, and write nothing, when ESPN answers with no game', async () => {
    espn = vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', json: async () => ({ events: [] }) }))
    vi.stubGlobal('fetch', espn)
    for (const body of [{ action: 'slot_options', gameId: 'slot-SFA' }, { action: 'match_slot', gameId: 'slot-SFA', espnEventId: ORANGE }]) {
      const fake = matchAdmin({ games: placeholderSlotRows })
      const res = await run(fake, body)
      expect(res.status).toBe(502)
      expect(await res.json()).toEqual({ error: MATCH_ERRORS.espnDown })
      expect(fake.writes).toEqual([])
    }
    expect(sync).not.toHaveBeenCalled()
  })

  it('match_slot answers 409 wrongSide, and writes nothing, for an ESPN game naming a team from the other side of the bracket', async () => {
    // ESPN names seed 2 (the 2-and-3 side) in the Orange Bowl: it can be the SFB row's game, never SFA's.
    const seed2 = asSeeds(pool26.playoff_seeds)[2]!
    const events = structuredClone(fx26.events) as unknown as Array<{ id: string; competitions: Array<{ competitors: Array<{ homeAway: string; team: unknown }> }> }>
    const home = events.find(e => e.id === ORANGE)!.competitions[0].competitors.find(c => c.homeAway === 'home')!
    home.team = { id: seed2.id, abbreviation: seed2.abbr, displayName: seed2.name, shortDisplayName: seed2.name }
    const answer = () => {
      espn = vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', json: async () => ({ events }) }))
      vi.stubGlobal('fetch', espn)
    }
    answer()
    const fake = matchAdmin({ games: placeholderSlotRows })
    const res = await run(fake, { action: 'match_slot', gameId: 'slot-SFA', espnEventId: ORANGE })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: MATCH_ERRORS.wrongSide })
    expect(fake.writes).toEqual([])
    expect(sync).not.toHaveBeenCalled()

    // The same game is the SFB row's to take: the seeds decide, not the round alone.
    answer()
    sync.mockResolvedValueOnce({ ok: true, games: 48, pending: 0 })
    const other = matchAdmin({ games: placeholderSlotRows })
    const ok = await run(other, { action: 'match_slot', gameId: 'slot-SFB', espnEventId: ORANGE })
    expect(ok.status).toBe(200)
    expect(other.writes).toEqual([
      { table: 'bowl_games', values: { espn_event_id: ORANGE }, eq: { id: 'slot-SFB', bowl_pool_id: 'bp-1' }, is: { espn_event_id: null } },
    ])
  })

  it('match_slot writes nothing when ESPN fails (502)', async () => {
    espnDown()
    const fake = matchAdmin({ games: placeholderSlotRows })
    const res = await run(fake, { action: 'match_slot', gameId: 'slot-SFA', espnEventId: ORANGE })
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: MATCH_ERRORS.espnDown })
    expect(fake.writes).toEqual([])
    expect(sync).not.toHaveBeenCalled()
  })

  it('match_slot writes nothing when the plan refuses the game', async () => {
    espnAnswers()
    const fake = matchAdmin({ games: withSfa({ espn_event_id: SUGAR }) })
    const res = await run(fake, { action: 'match_slot', gameId: 'slot-SFB', espnEventId: SUGAR })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: MATCH_ERRORS.takenElsewhere })
    expect(fake.writes).toEqual([])
    expect(sync).not.toHaveBeenCalled()
  })

  it('match_slot answers 409 when the row was matched since the page loaded', async () => {
    espnAnswers()
    const fake = matchAdmin({ games: placeholderSlotRows, written: false })
    const res = await run(fake, { action: 'match_slot', gameId: 'slot-SFA', espnEventId: ORANGE })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: MATCH_ERRORS.alreadyMatched })
    expect(sync).not.toHaveBeenCalled()
  })

  it('match_slot answers 409 takenElsewhere when the write hits the unique constraint (error code 23505)', async () => {
    espnAnswers()
    const fake = matchAdmin({ games: placeholderSlotRows, error: { code: '23505', message: 'duplicate key value violates unique constraint' } })
    const res = await run(fake, { action: 'match_slot', gameId: 'slot-SFA', espnEventId: ORANGE })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: MATCH_ERRORS.takenElsewhere })
    expect(sync).not.toHaveBeenCalled()
  })

  it('match_slot still replies success with synced false when the sync after it fails', async () => {
    espnAnswers()
    sync.mockResolvedValueOnce({ ok: false, error: 'ESPN down' })
    const failed = await run(matchAdmin({ games: placeholderSlotRows }), { action: 'match_slot', gameId: 'slot-SFA', espnEventId: ORANGE })
    expect(failed.status).toBe(200)
    expect(await failed.json()).toEqual({ success: true, synced: false })

    sync.mockRejectedValueOnce(new Error('boom'))
    const threw = await run(matchAdmin({ games: placeholderSlotRows }), { action: 'match_slot', gameId: 'slot-SFA', espnEventId: ORANGE })
    expect(threw.status).toBe(200)
    expect(await threw.json()).toEqual({ success: true, synced: false })
  })

  it('unmatch_slot writes the detached patch, and answers 409 when a team was named since', async () => {
    const games = withSfa({ espn_event_id: ORANGE, name: 'Capital One Orange Bowl', kickoff_at: '2027-01-15T00:30:00.000Z' })
    const fake = matchAdmin({ games })
    const res = await run(fake, { action: 'unmatch_slot', gameId: 'slot-SFA' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(fake.writes).toEqual([
      { table: 'bowl_games', values: detachedSlotPatch('sf'), eq: { id: 'slot-SFA', bowl_pool_id: 'bp-1' }, is: { home_team: null, away_team: null } },
    ])

    const since = matchAdmin({ games, written: false })
    const refused = await run(since, { action: 'unmatch_slot', gameId: 'slot-SFA' })
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ error: MATCH_ERRORS.backedByTeams })

    // A team already named when the request is read: refused before any write.
    const backed = matchAdmin({ games: withSfa({ espn_event_id: ORANGE, home_team: T('84') as never }) })
    const early = await run(backed, { action: 'unmatch_slot', gameId: 'slot-SFA' })
    expect(early.status).toBe(409)
    expect(backed.writes).toEqual([])
    expect(sync).not.toHaveBeenCalled()
  })

  it('answers 400 without a game id, or without an ESPN game for match_slot', async () => {
    espnAnswers()
    for (const body of [{ action: 'slot_options' }, { action: 'match_slot', gameId: 'slot-SFA' }, { action: 'match_slot', espnEventId: ORANGE }, { action: 'unmatch_slot', gameId: 7 }]) {
      const fake = matchAdmin({ games: placeholderSlotRows })
      const res = await run(fake, body)
      expect(res.status).toBe(400)
      expect(fake.reads).toEqual([])
      expect(fake.writes).toEqual([])
    }
    expect(espn).not.toHaveBeenCalled()
  })
})

describe('POST /api/bowl/settings finish_pool', () => {
  const finished = rows2025.map(r => ({ ...r, status: 'final' as const }))
  const run = async (games: BowlGameRow[], status = 'open') => {
    const fake = recordingAdmin({ pool: pool25, games })
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ...allowed, pool: { ...allowed.pool, status } })
    const res = await settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', action: 'finish_pool' }))
    return { res, fake }
  }

  it('answers 409 with NOT_OVER_ERROR while a counted game is unfinished, and writes nothing', async () => {
    const games = finished.map((r, i) => (i === 0 ? { ...r, status: 'in_progress' as const } : r))
    const { res, fake } = await run(games)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: NOT_OVER_ERROR })
    expect(fake.writes).toEqual([])
  })

  it('answers 409 with NOT_OVER_ERROR while the championship is final with one team, and writes nothing', async () => {
    const games = finished.map(r => (r.round === 'final' ? { ...r, away_team: null } : r))
    const { res, fake } = await run(games)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: NOT_OVER_ERROR })
    expect(fake.writes).toEqual([])
  })

  it('ignores a dropped bowl that never played', async () => {
    const dropped = { ...finished.find(r => r.round === 'bowl')!, included: false, status: 'scheduled' as const }
    const games = finished.map(r => (r.id === dropped.id ? dropped : r))
    const { res } = await run(games)
    expect(res.status).toBe(200)
  })

  it('sets pools.status to completed once every counted game is final or voided', async () => {
    const bowl = finished.find(r => r.round === 'bowl')!
    const games = finished.map(r => (r.id === bowl.id ? { ...r, status: 'scheduled' as const, voided: true } : r))
    const { res, fake } = await run(games)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(fake.writes).toEqual([{ table: 'pools', op: 'update', values: { status: 'completed' }, where: { id: 'pool-1' } }])
    expect(sync).not.toHaveBeenCalled()
  })

  it('on a completed pool answers success and writes nothing', async () => {
    const { res, fake } = await run(finished, 'completed')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(fake.writes).toEqual([])
  })

  it('is refused for a non-commissioner', async () => {
    const fake = recordingAdmin({ pool: pool25, games: finished })
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ok: false, status: 403, error: 'Commissioner access required' })
    const res = await settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', action: 'finish_pool' }))
    expect(res.status).toBe(403)
    expect(fake.writes).toEqual([])
    expect(fake.reads).toEqual([])
  })
})

/** Records every query on the entrant tables in order, with its filters. */
type ECall = { op: 'select' | 'update' | 'delete'; table: string; values?: unknown; where: Record<string, unknown> }
function entrantAdmin(opts: {
  entrant?: Record<string, unknown> | null
  entry?: Record<string, unknown> | null
  latestEntry?: Record<string, unknown> | null
  remaining?: number | null
  updateError?: { code?: string; message: string } | null
} = {}) {
  const calls: ECall[] = []
  const has = <K extends keyof typeof opts>(k: K, dflt: unknown) => (k in opts ? opts[k] : dflt)
  return {
    calls,
    from(table: string) {
      let op: ECall['op'] = 'select'
      let values: unknown
      let head = false
      const where: Record<string, unknown> = {}
      const b = {
        select(_cols?: string, o?: { head?: boolean }) { head = !!o?.head; return b },
        update(v: unknown) { op = 'update'; values = v; return b },
        delete() { op = 'delete'; return b },
        eq(col: string, val: unknown) { where[col] = val; return b },
        order() { return b },
        limit() { return b },
        maybeSingle: async () => {
          calls.push({ op, table, where })
          if (table === 'bowl_entrants') return { data: has('entrant', { id: 'en-1', name: 'Pat', email: 'pat@example.com', confirmation_sent_at: null }), error: null }
          if (where.entrant_id) return { data: has('latestEntry', { id: 'ey-9', entry_name: 'Pat Picks', tiebreaker: 52 }), error: null }
          return { data: has('entry', { id: 'ey-1', entrant_id: 'en-1' }), error: null }
        },
        then(resolve: (v: unknown) => unknown) {
          let res: Record<string, unknown>
          if (op === 'select') {
            calls.push({ op, table, where })
            if (table === 'bowl_entries' && head) res = { count: has('remaining', 1), error: null }
            else res = { data: table === 'bowl_games' ? rows2025 : [], error: null }
          } else {
            calls.push({ op, table, ...(op === 'update' ? { values } : {}), where })
            res = { error: op === 'update' && table === 'bowl_entrants' ? has('updateError', null) : null }
          }
          return Promise.resolve(res).then(resolve)
        },
      }
      return b
    },
  }
}

describe('POST /api/bowl/entrants update_entrant', () => {
  const run = async (fake: ReturnType<typeof entrantAdmin>, body: Record<string, unknown>) => {
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce(allowed)
    return entrantsPOST(post('/api/bowl/entrants', { bowlPoolId: 'bp-1', action: 'update_entrant', entrantId: 'en-1', ...body }))
  }
  const updates = (fake: ReturnType<typeof entrantAdmin>) => fake.calls.filter(c => c.op === 'update')

  it('an email change writes one update with the email, a new token and cleared confirmation, then sends once', async () => {
    const fake = entrantAdmin()
    send.mockResolvedValueOnce(true)
    const res = await run(fake, { email: ' New@Example.com ' })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ success: true, emailed: true })
    const ups = updates(fake)
    expect(ups).toHaveLength(1)
    expect(ups[0]).toEqual({
      op: 'update', table: 'bowl_entrants',
      values: { email: 'new@example.com', access_token: expect.stringMatching(/^[a-f0-9]{48}$/), confirmation_sent_at: null, confirmation_error: null },
      where: { id: 'en-1', bowl_pool_id: 'bp-1' },
    })
    const token = (ups[0].values as { access_token: string }).access_token
    expect(text).not.toContain(token)
    expect(token).not.toBe('f'.repeat(48))
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(fake, 'en-1', expect.objectContaining({ entryName: 'Pat Picks' }), pool25.public_slug)
    // the send came after the update
    const order = fake.calls.map(c => `${c.op} ${c.table}`)
    expect(order.indexOf('update bowl_entrants')).toBeLessThan(order.lastIndexOf('select bowl_games'))
  })
  it('a new name and email go in the same single update', async () => {
    const fake = entrantAdmin()
    send.mockResolvedValueOnce(true)
    await run(fake, { name: ' Patricia ', email: 'new@example.com' })
    expect(updates(fake)).toHaveLength(1)
    expect(updates(fake)[0].values).toEqual({
      name: 'Patricia', email: 'new@example.com', access_token: expect.any(String), confirmation_sent_at: null, confirmation_error: null,
    })
  })
  it('a name-only change writes only the name and sends nothing', async () => {
    const fake = entrantAdmin()
    const res = await run(fake, { name: 'Patricia' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, emailed: null })
    expect(updates(fake)).toEqual([{ op: 'update', table: 'bowl_entrants', values: { name: 'Patricia' }, where: { id: 'en-1', bowl_pool_id: 'bp-1' } }])
    expect(send).not.toHaveBeenCalled()
  })
  it('an unchanged email and name is a no-op', async () => {
    const fake = entrantAdmin()
    const res = await run(fake, { name: 'Pat', email: 'PAT@example.com' })
    expect(await res.json()).toEqual({ success: true, emailed: null })
    expect(updates(fake)).toEqual([])
    expect(send).not.toHaveBeenCalled()
  })
  it('an email another person in the pool has is 409 with nothing sent', async () => {
    const fake = entrantAdmin({ updateError: { code: '23505', message: 'duplicate key' } })
    const res = await run(fake, { email: 'taken@example.com' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: EMAIL_IN_USE_ERROR })
    expect(send).not.toHaveBeenCalled()
  })
  it('a bad email or name is 400 with nothing written', async () => {
    const fake = entrantAdmin()
    const a = await run(fake, { email: 'nope' })
    expect(a.status).toBe(400)
    expect(await a.json()).toEqual({ error: "That doesn't look like an email address." })
    const b = await run(fake, { name: '' })
    expect(b.status).toBe(400)
    expect(updates(fake)).toEqual([])
  })
  it('a person not in this pool is 404 with nothing written', async () => {
    const fake = entrantAdmin({ entrant: null })
    const res = await run(fake, { email: 'new@example.com' })
    expect(res.status).toBe(404)
    expect(updates(fake)).toEqual([])
    expect(fake.calls[0].where).toEqual({ id: 'en-1', bowl_pool_id: 'bp-1' })
  })
  it('a failed send after the change still answers 200 with emailed false', async () => {
    const fake = entrantAdmin()
    send.mockResolvedValueOnce(false)
    const res = await run(fake, { email: 'new@example.com' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, emailed: false })
  })
  it('a confirmation that cannot even be built after the change still answers 200 with emailed false, and no token', async () => {
    // No lock time: building the sheet for the email throws after the email and token have changed.
    const fake = entrantAdmin()
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ...allowed, bowlPool: { ...pool25, lock_at: null } })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await entrantsPOST(post('/api/bowl/entrants', { bowlPoolId: 'bp-1', action: 'update_entrant', entrantId: 'en-1', email: 'new@example.com' }))
    spy.mockRestore()
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ success: true, emailed: false })
    const token = (updates(fake)[0].values as { access_token: string }).access_token
    expect(text).not.toContain(token)
    expect(send).not.toHaveBeenCalled()
  })
  it('sends even when the last confirmation went out seconds ago (no cooldown)', async () => {
    const fake = entrantAdmin({ entrant: { id: 'en-1', name: 'Pat', email: 'pat@example.com', confirmation_sent_at: new Date().toISOString() } })
    send.mockResolvedValueOnce(true)
    const res = await run(fake, { email: 'new@example.com' })
    expect(await res.json()).toEqual({ success: true, emailed: true })
  })
})

describe('POST /api/bowl/entrants remove_entry', () => {
  const run = async (fake: ReturnType<typeof entrantAdmin>, entryId = 'ey-1') => {
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce(allowed)
    return entrantsPOST(post('/api/bowl/entrants', { bowlPoolId: 'bp-1', action: 'remove_entry', entryId }))
  }
  const deletes = (fake: ReturnType<typeof entrantAdmin>) => fake.calls.filter(c => c.op === 'delete')

  it('keeps the person when they have another entry', async () => {
    const fake = entrantAdmin({ remaining: 1 })
    const res = await run(fake)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, removedPerson: false })
    expect(deletes(fake)).toEqual([{ op: 'delete', table: 'bowl_entries', where: { id: 'ey-1', bowl_pool_id: 'bp-1' } }])
  })
  it('deletes the person after their only entry, entry first', async () => {
    const fake = entrantAdmin({ remaining: 0 })
    const res = await run(fake)
    expect(await res.json()).toEqual({ success: true, removedPerson: true })
    expect(deletes(fake)).toEqual([
      { op: 'delete', table: 'bowl_entries', where: { id: 'ey-1', bowl_pool_id: 'bp-1' } },
      { op: 'delete', table: 'bowl_entrants', where: { id: 'en-1', bowl_pool_id: 'bp-1' } },
    ])
    const count = fake.calls.find(c => c.op === 'select' && c.table === 'bowl_entries' && c.where.entrant_id)
    expect(count?.where).toEqual({ entrant_id: 'en-1', bowl_pool_id: 'bp-1' })
  })
  it('does not delete the person when the count is unknown', async () => {
    const fake = entrantAdmin({ remaining: null })
    const res = await run(fake)
    expect(await res.json()).toEqual({ success: true, removedPerson: false })
    expect(deletes(fake).map(c => c.table)).toEqual(['bowl_entries'])
  })
  it('an entry not in this pool is 404 and deletes nothing', async () => {
    const fake = entrantAdmin({ entry: null })
    const res = await run(fake, 'ey-other')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Entry not found.' })
    expect(deletes(fake)).toEqual([])
    expect(fake.calls[0].where).toEqual({ id: 'ey-other', bowl_pool_id: 'bp-1' })
  })
})

describe('POST /api/bowl/entrants set_active', () => {
  const run = async (fake: ReturnType<typeof entrantAdmin>, body: Record<string, unknown> = { active: false }) => {
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce(allowed)
    return entrantsPOST(post('/api/bowl/entrants', { bowlPoolId: 'bp-1', action: 'set_active', entrantId: 'en-1', ...body }))
  }
  it('updates only active, filtered on the person and the pool', async () => {
    const fake = entrantAdmin()
    const res = await run(fake)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(fake.calls.filter(c => c.op === 'update')).toEqual([
      { op: 'update', table: 'bowl_entrants', values: { active: false }, where: { id: 'en-1', bowl_pool_id: 'bp-1' } },
    ])
  })
  it('is 404 for a person not in this pool, with no update', async () => {
    const fake = entrantAdmin({ entrant: null })
    const res = await run(fake)
    expect(res.status).toBe(404)
    expect(fake.calls.filter(c => c.op === 'update')).toEqual([])
  })
  it('is 400 when active is not a boolean', async () => {
    const fake = entrantAdmin()
    const res = await run(fake, { active: 'no' })
    expect(res.status).toBe(400)
    expect(fake.calls).toEqual([])
  })
})

describe('POST /api/bowl/entrants set_verified', () => {
  const run = async (fake: ReturnType<typeof entrantAdmin>, body: Record<string, unknown> = {}) => {
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce(allowed)
    return entrantsPOST(post('/api/bowl/entrants', { bowlPoolId: 'bp-1', action: 'set_verified', entryId: 'ey-1', verified: true, ...body }))
  }
  it.each([true, false])('writes only verified (%s), filtered on the entry and the pool', async verified => {
    const fake = entrantAdmin()
    const res = await run(fake, { verified })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(fake.calls.filter(c => c.op !== 'select')).toEqual([
      { op: 'update', table: 'bowl_entries', values: { verified }, where: { id: 'ey-1', bowl_pool_id: 'bp-1' } },
    ])
    expect(send).not.toHaveBeenCalled()
  })
  it('is 404 for an entry not in this pool', async () => {
    const fake = entrantAdmin({ entry: null })
    const res = await run(fake, { entryId: 'ey-other' })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Entry not found.' })
  })
  it('is 400 with no entry id, or when verified is not a boolean, and touches nothing', async () => {
    for (const body of [{ entryId: '' }, { entryId: 7 }, { verified: 'yes' }, { verified: null }]) {
      const fake = entrantAdmin()
      const res = await run(fake, body)
      expect(res.status).toBe(400)
      expect(fake.calls).toEqual([])
    }
  })
})

describe('POST /api/bowl/entrants notify_repick', () => {
  type Row = Record<string, unknown>
  type Query = { table: string; where: Record<string, unknown>; in: Array<[string, unknown]> }
  const team = (id: string, name: string) => ({ id, abbr: id, name, rank: null, logo: null })
  const bowlRow = rows2025.find(r => r.round === 'bowl')!
  const reopenedGame = { ...bowlRow, id: 'g1', name: 'Pop-Tarts Bowl', included: true, voided: false, reopened_at: '2026-12-08T12:00:00Z', away_team: team('10', 'Iowa State'), home_team: team('20', 'Miami') }
  const person = (id: string, over: Row = {}) => ({ id, name: `Name ${id}`, email: `${id}@example.com`, active: true, confirmation_sent_at: '2026-12-01T00:00:00Z', repick_notice_sent_at: null, ...over })

  /** A read-only fake that records every query and its filters, in order. Stamps are made by the fake sender. */
  function noticeAdmin(over: { games?: Row[]; entrants?: Row[]; entries?: Row[]; picks?: Row[] } = {}) {
    const queries: Query[] = []
    const tables: Record<string, Row[]> = {
      bowl_games: over.games ?? [reopenedGame],
      bowl_entrants: over.entrants ?? [person('en-1'), person('en-2'), person('en-3')],
      bowl_entries: over.entries ?? [1, 2, 3].map(n => ({ id: `ey-${n}`, entrant_id: `en-${n}`, entry_name: `Entry ${n}` })),
      bowl_picks: over.picks ?? [],
    }
    return {
      queries, tables,
      from(table: string) {
        const q: Query = { table, where: {}, in: [] }
        queries.push(q)
        const b: Record<string, unknown> = {
          select: () => b,
          eq: (c: string, v: unknown) => { q.where[c] = v; return b },
          in: (c: string, v: unknown) => { q.in.push([c, v]); return b },
          order: () => b, range: () => b,
          then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(resolve),
        }
        return b
      },
    }
  }

  /** A sender that records who it was called for and stamps them, as the real one does. */
  const stampingSender = (fake: ReturnType<typeof noticeAdmin>, ms = 0, outcomes: Record<string, 'sent' | 'failed' | 'quota'> = {}) => {
    notice.mockImplementation(async (_a, id, _i, _s, sentSince) => {
      const row = fake.tables.bowl_entrants.find(e => e.id === id)!
      if (row.repick_notice_sent_at && Date.parse(row.repick_notice_sent_at as string) >= Date.parse(sentSince)) return 'already'
      if (ms) await new Promise(r => setTimeout(r, ms))
      const outcome = outcomes[id] ?? 'sent'
      if (outcome === 'sent') fake.tables.bowl_entrants.find(e => e.id === id)!.repick_notice_sent_at = new Date().toISOString()
      return outcome
    })
  }
  const sentTo = () => notice.mock.calls.map(c => c[1])

  const run = async (fake: ReturnType<typeof noticeAdmin>, body: Record<string, unknown> = { mode: 'new' }) => {
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce(allowed)
    const p = entrantsPOST(post('/api/bowl/entrants', { bowlPoolId: 'bp-1', action: 'notify_repick', ...body }))
    await vi.runAllTimersAsync()
    return p
  }

  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-08T13:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })

  it('emails three people one at a time in entrant-id order and says so', async () => {
    const fake = noticeAdmin()
    stampingSender(fake)
    const res = await run(fake)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, sent: 3, failed: 0, remaining: 0, skipped: 0, quota: false, last: 'en-3' })
    expect(sentTo()).toEqual(['en-1', 'en-2', 'en-3'])
    expect(notice.mock.calls[1][2]).toEqual({
      poolName: 'Office Bowls', name: 'Name en-2', lockAt: pool25.lock_at,
      entries: [{ entryName: 'Entry 2', games: ['Pop-Tarts Bowl: Iowa State vs Miami'] }],
    })
    expect(notice.mock.calls[1][3]).toBe(pool25.public_slug)
    expect(JSON.stringify(notice.mock.calls.map(c => [c[1], c[2], c[3]]))).not.toContain('@example.com')
  })

  it('reads only this pool\'s rows and only the picks of the reopened games', async () => {
    const fake = noticeAdmin()
    stampingSender(fake)
    await run(fake)
    expect(fake.queries).toEqual([
      { table: 'bowl_games', where: { bowl_pool_id: 'bp-1' }, in: [] },
      { table: 'bowl_entries', where: { bowl_pool_id: 'bp-1' }, in: [] },
      { table: 'bowl_entrants', where: { bowl_pool_id: 'bp-1' }, in: [] },
      { table: 'bowl_picks', where: {}, in: [['game_id', ['g1']]] },
    ])
  })

  it('stops at once on quota: no third send, and the reply says so', async () => {
    const fake = noticeAdmin()
    stampingSender(fake, 0, { 'en-2': 'quota' })
    const res = await run(fake)
    expect(await res.json()).toEqual({ success: true, sent: 1, failed: 0, remaining: 1, skipped: 0, quota: true, last: 'en-2' })
    expect(sentTo()).toEqual(['en-1', 'en-2'])
  })

  it('counts a failed send and carries on', async () => {
    const fake = noticeAdmin()
    stampingSender(fake, 0, { 'en-1': 'failed' })
    const res = await run(fake)
    expect(await res.json()).toEqual({ success: true, sent: 2, failed: 1, remaining: 0, skipped: 0, quota: false, last: 'en-3' })
    expect(sentTo()).toEqual(['en-1', 'en-2', 'en-3'])
  })

  it('waits the gap between sends, not after the last', async () => {
    const fake = noticeAdmin()
    const at: number[] = []
    notice.mockImplementation(async () => { at.push(Date.now()); return 'sent' })
    await run(fake)
    expect(at.map(t => t - at[0])).toEqual([0, 250, 500])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops after the time budget and reports the rest as remaining', async () => {
    const fake = noticeAdmin({ entrants: [1, 2, 3, 4].map(n => person(`en-${n}`)), entries: [1, 2, 3, 4].map(n => ({ id: `ey-${n}`, entrant_id: `en-${n}`, entry_name: `Entry ${n}` })) })
    stampingSender(fake, 10_000)
    const res = await run(fake)
    expect(REPICK_SEND_BUDGET_MS).toBe(18_000)
    expect(await res.json()).toEqual({ success: true, sent: 2, failed: 0, remaining: 2, skipped: 0, quota: false, last: 'en-2' })
    expect(sentTo()).toEqual(['en-1', 'en-2'])
  })

  it('mode new passes each person\'s newest reopen time as sentSince', async () => {
    const later = { ...reopenedGame, id: 'g2', name: 'Second Bowl', reopened_at: '2026-12-09T08:00:00Z' }
    const fake = noticeAdmin({ games: [reopenedGame, later], entries: [{ id: 'ey-1', entrant_id: 'en-1', entry_name: 'Entry 1' }] })
    stampingSender(fake)
    await run(fake, { mode: 'new' })
    expect(notice.mock.calls.map(c => c[4])).toEqual(['2026-12-09T08:00:00.000Z'])
  })

  it('mode all passes the request time minus the cooldown as sentSince', async () => {
    const fake = noticeAdmin()
    stampingSender(fake)
    await run(fake, { mode: 'all' })
    const expected = new Date(Date.parse('2026-12-08T13:00:00Z') - REPICK_REMIND_COOLDOWN_MS).toISOString()
    expect(notice.mock.calls.map(c => c[4])).toEqual([expected, expected, expected])
  })

  it('an already outcome counts as neither sent nor failed, advances last, and waits no gap', async () => {
    const fake = noticeAdmin()
    const at: number[] = []
    notice.mockImplementation(async (_a, id) => { at.push(Date.now()); return id === 'en-2' ? 'already' : 'sent' })
    const res = await run(fake)
    expect(await res.json()).toEqual({ success: true, sent: 2, failed: 0, remaining: 0, skipped: 0, quota: false, last: 'en-3' })
    expect(sentTo()).toEqual(['en-1', 'en-2', 'en-3'])
    expect(at.map(t => t - at[0])).toEqual([0, 250, 250])
  })

  it('two back-to-back reminders over the same three people send three emails, not six', async () => {
    const fake = noticeAdmin()
    let real = 0
    stampingSender(fake)
    const inner = notice.getMockImplementation()!
    notice.mockImplementation(async (...a) => { const o = await inner(...a); if (o === 'sent') real++; return o })
    await run(fake, { mode: 'all' })
    await run(fake, { mode: 'all' })
    expect(real).toBe(3)
  })

  it('mode new again after a full run sends nothing', async () => {
    const fake = noticeAdmin()
    stampingSender(fake)
    await run(fake)
    notice.mockClear()
    vi.setSystemTime(new Date('2026-12-08T14:00:00Z'))
    const res = await run(fake)
    expect(await res.json()).toEqual({ success: true, sent: 0, failed: 0, remaining: 0, skipped: 0, quota: false, last: null })
    expect(notice).not.toHaveBeenCalled()
  })

  it('with a cursor, people at or before it are not sent to or counted', async () => {
    const fake = noticeAdmin()
    stampingSender(fake)
    const res = await run(fake, { mode: 'all', after: 'en-1' })
    expect(await res.json()).toEqual({ success: true, sent: 2, failed: 0, remaining: 0, skipped: 0, quota: false, last: 'en-3' })
    expect(sentTo()).toEqual(['en-2', 'en-3'])
  })

  it('mode all, continued with the cursor, never emails the same person twice', async () => {
    const fake = noticeAdmin()
    stampingSender(fake, 10_000)
    const first = await (await run(fake, { mode: 'all' })).json()
    expect(first).toMatchObject({ sent: 2, remaining: 1, last: 'en-2' })
    const second = await (await run(fake, { mode: 'all', after: first.last })).json()
    expect(second).toMatchObject({ sent: 1, remaining: 0, last: 'en-3' })
    expect(sentTo()).toEqual(['en-1', 'en-2', 'en-3'])
  })

  it('reports a person whose confirmation never went out as skipped and does not email them', async () => {
    const fake = noticeAdmin({ entrants: [person('en-1'), person('en-2', { confirmation_sent_at: null }), person('en-3', { active: false })] })
    stampingSender(fake)
    const res = await run(fake)
    expect(await res.json()).toEqual({ success: true, sent: 1, failed: 0, remaining: 0, skipped: 1, quota: false, last: 'en-1' })
    expect(sentTo()).toEqual(['en-1'])
  })

  it('does not email someone who already has a pick on the changed game', async () => {
    const fake = noticeAdmin({ picks: [{ entry_id: 'ey-1', game_id: 'g1', team_id: '10' }] })
    stampingSender(fake)
    await run(fake)
    expect(sentTo()).toEqual(['en-2', 'en-3'])
  })

  it('is 409 and sends nothing once picks are locked', async () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    const fake = noticeAdmin()
    stampingSender(fake)
    const res = await run(fake)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Picks are locked. Nobody can make a pick now.' })
    expect(notice).not.toHaveBeenCalled()
  })

  it('is 409 and sends nothing when the pool has no lock time', async () => {
    const fake = noticeAdmin()
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ...allowed, bowlPool: { ...pool25, lock_at: null } })
    const res = await entrantsPOST(post('/api/bowl/entrants', { bowlPoolId: 'bp-1', action: 'notify_repick', mode: 'new' }))
    expect(res.status).toBe(409)
    expect(notice).not.toHaveBeenCalled()
  })

  it('is 400 for any mode other than new or all, and for a cursor that is not a string, with nothing read or sent', async () => {
    for (const body of [{ mode: 'everyone' }, {}, { mode: 'new', after: 5 }, { mode: 'new', after: null }]) {
      const fake = noticeAdmin()
      const res = await run(fake, body)
      expect(res.status).toBe(400)
      expect(fake.queries).toEqual([])
    }
    expect(notice).not.toHaveBeenCalled()
  })
})

describe('who a change is made for (the change history names them)', () => {
  const settings = async (body: Record<string, unknown>, opts: Partial<Parameters<typeof recordingAdmin>[0]> = {}) => {
    const { writes, clientFor } = whoWrites(() => recordingAdmin({ pool: pool25, games: rows2025, ...opts }))
    vi.mocked(createAdminClient).mockImplementation(clientFor as never)
    check.mockResolvedValueOnce(allowed)
    const res = await settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', ...body }))
    expect(res.status).toBe(200)
    return writes
  }
  const entrants = async (body: Record<string, unknown>) => {
    const { writes, clientFor } = whoWrites(() => entrantAdmin())
    vi.mocked(createAdminClient).mockImplementation(clientFor as never)
    check.mockResolvedValueOnce(allowed)
    const res = await entrantsPOST(post('/api/bowl/entrants', { bowlPoolId: 'bp-1', ...body }))
    expect(res.status).toBe(200)
    return writes
  }

  it('closing entries and allowing edits are the commissioner', async () => {
    expect(await settings({ action: 'close_entries' })).toEqual(['user-1: update bowl_pools'])
    expect(await settings({ action: 'set_allow_edits', value: true })).toEqual(['user-1: update bowl_pools'])
  })

  it('voiding a game is the commissioner; the picks it clears are not a change of their own', async () => {
    const game = rows2025.find(r => r.round === 'bowl')!
    const writes = await settings({ action: 'void_game', gameId: game.id, reason: 'Lightning' })
    expect(writes).toContain('user-1: update bowl_games')
    expect(writes.filter(w => w.startsWith('user-1:') && !w.endsWith('bowl_games'))).toEqual([])
  })

  it('finishing the pool is the commissioner', async () => {
    expect(await settings({ action: 'finish_pool' })).toEqual(['user-1: update pools'])
  })

  it('the Verified box, the private link switch and a fixed name are the commissioner', async () => {
    expect(await entrants({ action: 'set_verified', entryId: 'ey-1', verified: true })).toEqual(['user-1: update bowl_entries'])
    expect(await entrants({ action: 'set_active', entrantId: 'en-1', active: false })).toEqual(['user-1: update bowl_entrants'])
    expect(await entrants({ action: 'update_entrant', entrantId: 'en-1', name: 'Patricia' })).toEqual(['user-1: update bowl_entrants'])
  })

  it('emailing a link again is the commissioner; the email after a fixed address is part of the fix', async () => {
    send.mockResolvedValue(true)
    const { writes, clientFor } = whoWrites(() => entrantAdmin())
    vi.mocked(createAdminClient).mockImplementation(clientFor as never)
    const stampedBy = async (body: Record<string, unknown>) => {
      check.mockResolvedValueOnce(allowed)
      send.mockClear()
      await entrantsPOST(post('/api/bowl/entrants', { bowlPoolId: 'bp-1', entrantId: 'en-1', ...body }))
      writes.length = 0
      send.mock.calls[0][0].from('bowl_entrants').update({})
      return writes[0]
    }
    expect(await stampedBy({ action: 'resend' })).toBe('user-1: update bowl_entrants')
    expect(await stampedBy({ action: 'update_entrant', email: 'new@example.com' })).toBe('site: update bowl_entrants')
  })

  it('removing a last entry removes the person too, both by the commissioner', async () => {
    const { writes, clientFor } = whoWrites(() => entrantAdmin({ remaining: 0 }))
    vi.mocked(createAdminClient).mockImplementation(clientFor as never)
    check.mockResolvedValueOnce(allowed)
    await entrantsPOST(post('/api/bowl/entrants', { bowlPoolId: 'bp-1', action: 'remove_entry', entryId: 'ey-1' }))
    expect(writes).toEqual(['user-1: delete bowl_entries', 'user-1: delete bowl_entrants'])
  })
})
