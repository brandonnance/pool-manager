import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireBowlCommissioner, syncBowlPool, type BowlCommissionerCheck } from '@/lib/bowl/server'
import { sendConfirmation } from '@/lib/bowl/send'
import { pool25, rows2025 } from '@/lib/bowl/__tests__/helpers'
import { POST as syncPOST, maxDuration as syncMaxDuration } from '../sync/route'
import { POST as settingsPOST } from '../settings/route'
import { POST as entrantsPOST, maxDuration as entrantsMaxDuration } from '../entrants/route'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/bowl/server', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/bowl/server')>()),
  requireBowlCommissioner: vi.fn(),
  syncBowlPool: vi.fn(),
}))
vi.mock('@/lib/bowl/send', () => ({ sendConfirmation: vi.fn() }))

const check = vi.mocked(requireBowlCommissioner)
const sync = vi.mocked(syncBowlPool)
const send = vi.mocked(sendConfirmation)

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
  ['settings set_seeds', settingsPOST, '/api/bowl/settings', { action: 'set_seeds', seeds: {} }],
  ['settings confirm_seeds', settingsPOST, '/api/bowl/settings', { action: 'confirm_seeds', seeds: {} }],
  ['settings open_entries', settingsPOST, '/api/bowl/settings', { action: 'open_entries' }],
  ['settings close_entries', settingsPOST, '/api/bowl/settings', { action: 'close_entries' }],
  ['settings set_allow_edits', settingsPOST, '/api/bowl/settings', { action: 'set_allow_edits', value: true }],
  ['entrants resend', entrantsPOST, '/api/bowl/entrants', { action: 'resend', entrantId: 'en-1' }],
]

describe('commissioner routes check first and write nothing when refused', () => {
  it.each(requests)('%s', async (_label, handler, url, rest) => {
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

  it('runs the sync once the check passes', async () => {
    check.mockResolvedValueOnce(allowed)
    sync.mockResolvedValueOnce({ ok: true, games: 46, pending: 0 })
    const res = await syncPOST(post('/api/bowl/sync', { bowlPoolId: 'bp-1' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, games: 46, pending: 0 })
    expect(sync).toHaveBeenCalledWith(admin, 'bp-1')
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
function settingsAdmin(opts: { games?: unknown[]; entryCount: number | null; confirmMatches?: boolean }) {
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
            ? { error: null }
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
  it('set_included is refused as locked', async () => {
    const bowl = rows2025.find(r => r.round === 'bowl')!
    const fake = settingsAdmin({ games: [bowl], entryCount: null })
    vi.mocked(createAdminClient).mockReturnValue(fake as never)
    check.mockResolvedValueOnce({ ...allowed, bowlPool: { ...pool25, entries_open: false } })
    const res = await settingsPOST(post('/api/bowl/settings', { bowlPoolId: 'bp-1', action: 'set_included', gameId: bowl.id, included: false }))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: "Games can't be added or dropped once entries are in." })
    expect(fake.writes).toEqual([])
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
