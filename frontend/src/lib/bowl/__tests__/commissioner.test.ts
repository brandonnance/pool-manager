import { describe, it, expect, vi } from 'vitest'
import { createClient } from '@/lib/supabase/server'
import { requireBowlCommissioner, type Admin } from '../server'
import { pool } from './helpers'

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))

type Row = Record<string, unknown>

/** A read-only fake: a query returns the table's rows that match every `eq` filter. It has no write methods. */
function fakeDb(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const filters: Array<[string, unknown]> = []
      const rows = () => (tables[table] ?? []).filter(r => filters.every(([k, v]) => r[k] === v))
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => { filters.push([k, v]); return b },
        single: async () => {
          const r = rows()
          return r.length === 1 ? { data: r[0], error: null } : { data: null, error: { message: 'no single row' } }
        },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      }
      return b
    },
  }
}

const admin = fakeDb({
  bowl_pools: [pool({ id: 'bp-1', pool_id: 'pool-1' }), pool({ id: 'bp-2', pool_id: 'pool-2', public_slug: 'other' })],
  pools: [
    { id: 'pool-1', org_id: 'org-1', name: 'Office Bowls', status: 'open' },
    { id: 'pool-2', org_id: 'org-2', name: 'Other Bowls', status: 'open' },
  ],
}) as unknown as Admin

const ME = 'user-1'

/** The session the check reads the viewer's roles through (RLS applies there in real life). */
function signIn(userId: string | null, rows: { profile?: Row; org?: Row[]; pool?: Row[] } = {}) {
  vi.mocked(createClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    ...fakeDb({
      profiles: [{ id: ME, is_super_admin: false, ...rows.profile }],
      org_memberships: (rows.org ?? []).map(r => ({ user_id: ME, ...r })),
      pool_memberships: (rows.pool ?? []).map(r => ({ user_id: ME, ...r })),
    }),
  } as never)
}

const check = () => requireBowlCommissioner(admin, 'bp-1')
const refused = (status: number) => expect.objectContaining({ ok: false, status })

describe('requireBowlCommissioner', () => {
  it('401 when signed out', async () => {
    signIn(null)
    expect(await check()).toEqual({ ok: false, status: 401, error: 'Unauthorized' })
  })

  it('404 for an unknown bowl pool', async () => {
    signIn(ME, { pool: [{ pool_id: 'pool-1', role: 'commissioner', status: 'approved' }] })
    expect(await requireBowlCommissioner(admin, 'no-such-pool')).toEqual({ ok: false, status: 404, error: 'Pool not found' })
  })

  it('403 for a signed-in person with no role here', async () => {
    signIn(ME)
    expect(await check()).toEqual({ ok: false, status: 403, error: 'Commissioner access required' })
  })

  it('403 for an approved member who is not a commissioner', async () => {
    signIn(ME, { org: [{ org_id: 'org-1', role: 'member' }], pool: [{ pool_id: 'pool-1', role: 'member', status: 'approved' }] })
    expect(await check()).toEqual(refused(403))
  })

  it('403 for a commissioner whose membership is still pending', async () => {
    signIn(ME, { pool: [{ pool_id: 'pool-1', role: 'commissioner', status: 'pending' }] })
    expect(await check()).toEqual(refused(403))
  })

  it('403 for a commissioner of a different pool', async () => {
    signIn(ME, { pool: [{ pool_id: 'pool-2', role: 'commissioner', status: 'approved' }] })
    expect(await check()).toEqual(refused(403))
    expect(await requireBowlCommissioner(admin, 'bp-2')).toMatchObject({ ok: true }) // their own pool
  })

  it('403 for an admin of a different org', async () => {
    signIn(ME, { org: [{ org_id: 'org-2', role: 'admin' }] })
    expect(await check()).toEqual(refused(403))
  })

  it('allows an approved commissioner of this pool', async () => {
    signIn(ME, { pool: [{ pool_id: 'pool-1', role: 'commissioner', status: 'approved' }] })
    expect(await check()).toEqual({
      ok: true, userId: ME, bowlPool: expect.objectContaining({ id: 'bp-1' }),
      pool: { id: 'pool-1', org_id: 'org-1', name: 'Office Bowls', status: 'open' },
    })
  })

  it('allows an admin of the pool\'s org, with no pool membership', async () => {
    signIn(ME, { org: [{ org_id: 'org-1', role: 'admin' }] })
    expect(await check()).toMatchObject({ ok: true, userId: ME })
  })

  it('allows a super admin with no membership at all', async () => {
    signIn(ME, { profile: { is_super_admin: true } })
    expect(await check()).toMatchObject({ ok: true, userId: ME })
  })
})
