import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { whoWrites } from '@/lib/supabase/__tests__/who-writes'
import { memoryAdmin, ndWeek, POOLS, type Row } from '@/lib/desperation/__tests__/memory-admin'
import { POST } from '../route'

let db: ReturnType<typeof memoryAdmin>
let spy: ReturnType<typeof whoWrites>
let role: Row | null
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: (options?: { actor: string }) => spy.clientFor(options) }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'derek@example.com' } } }) },
    from: (table: string) => {
      const row = { profiles: { is_super_admin: false, display_name: 'D' }, pool_memberships: role }[table] ?? null
      const b = { select: () => b, eq: () => b, single: async () => ({ data: row }), maybeSingle: async () => ({ data: row }) }
      return b
    },
  }),
}))

const post = async (body: object) => {
  const res = await POST(new NextRequest('http://localhost/api/desperation/settings', { method: 'POST', body: JSON.stringify({ ndPoolId: 'nd1', ...body }) }))
  return { status: res.status, body: await res.json() }
}
const stored = () => db.tables.pools[0].status
const season = (week17: string, week18: string, status = 'open') => {
  db = memoryAdmin({ ...POOLS, pools: [{ ...POOLS.pools[0], status }], nd_weeks: [ndWeek(17, { status: week17 }), ndWeek(18, { status: week18 })] })
}

beforeEach(() => {
  role = { role: 'commissioner', status: 'approved' }
  season('final', 'final')
  spy = whoWrites(() => db.admin)
})

describe('finishing the season', () => {
  it('is the commissioner in the change history', async () => {
    await post({ pool_status: 'completed', self_join_enabled: false })
    expect(spy.writes).toEqual(['u1: update pools', 'u1: update nd_pools'])
  })

  it('finishes the pool once Week 18 is final', async () => {
    expect(await post({ pool_status: 'completed' })).toEqual({ status: 200, body: expect.objectContaining({ success: true, pool_status: 'completed' }) })
    expect(stored()).toBe('completed')
  })

  it.each([['final', 'open'], ['open', 'final'], ['final', 'in_progress']])('refuses with Week 17 %s and Week 18 %s', async (w17, w18) => {
    season(w17, w18)
    const res = await post({ pool_status: 'completed' })
    expect(res.status).toBe(409)
    expect(res.body.error).toBe('The season is not over yet. Week 18 has to be final first.')
    expect(stored()).toBe('open')
  })

  it('refuses when the schedule cannot be read', async () => {
    db.fail({ table: 'nd_weeks', op: 'select' })
    expect((await post({ pool_status: 'completed' })).status).toBe(409)
    expect(stored()).toBe('open')
  })

  it('refuses a pool that never opened, and a second press changes nothing', async () => {
    season('final', 'final', 'draft')
    expect((await post({ pool_status: 'completed' })).status).toBe(409)
    expect(stored()).toBe('draft')
    season('final', 'final', 'completed')
    expect((await post({ pool_status: 'completed' })).status).toBe(200)
  })

  it('is for the commissioner only', async () => {
    role = { role: 'member', status: 'approved' }
    expect((await post({ pool_status: 'completed' })).status).toBe(403)
    expect(stored()).toBe('open')
  })

  it('says so when the write fails', async () => {
    db.fail({ table: 'pools', op: 'update' })
    expect((await post({ pool_status: 'completed' })).status).toBe(500)
  })
})

describe('opening', () => {
  it('opens a draft, and never reopens a finished pool', async () => {
    season('open', 'open', 'draft')
    expect((await post({ pool_status: 'open' })).status).toBe(200)
    expect(stored()).toBe('open')
    season('final', 'final', 'completed')
    expect((await post({ pool_status: 'open' })).status).toBe(409)
    expect(stored()).toBe('completed')
  })

  it('refuses a status it does not know', async () => {
    expect((await post({ pool_status: 'locked' })).status).toBe(400)
    expect(stored()).toBe('open')
  })
})
