import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const ME = '11111111-1111-4111-8111-111111111111'
const DREW = '22222222-2222-4222-8222-222222222222'
const DEREK = '33333333-3333-4333-8333-333333333333'
const PLAYER = '44444444-4444-4444-8444-444444444444'
const ASKING = '55555555-5555-4555-8555-555555555555'
const DREWS = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CURLEE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const POOL = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

type Row = Record<string, unknown>
let user: { id: string } | null
let superAdmin: boolean
let db: Record<string, Row[]>
let log: string[]
/** A table whose reads, or whose writes ("write:<table>"), fail */
let broken: string | null

/** Enough of the database to read, update and upsert by what is asked. */
const client = (actor: string) => ({
  from: (table: string) => {
    const tests: Array<(r: Row) => boolean> = []
    let write: { op: 'update' | 'upsert'; rows: Row[]; on: string[]; ignore: boolean } | null = null
    const run = () => {
      if (broken === (write ? `write:${table}` : table)) return { data: null, error: { message: `${table} is down` } }
      const found = () => db[table].filter((r) => tests.every((t) => t(r)))
      if (!write) return { data: found(), error: null }
      log.push(`${actor}: ${write.op} ${table}`)
      if (write.op === 'update') return { data: found().map((r) => Object.assign(r, write!.rows[0])), error: null }
      for (const row of write.rows) {
        const same = db[table].find((r) => write!.on.every((k) => r[k] === row[k]))
        if (!same) db[table].push({ ...row })
        else if (!write.ignore) Object.assign(same, row)
      }
      return { data: null, error: null }
    }
    const q = {
      select: () => q, order: () => q,
      eq: (k: string, v: unknown) => { tests.push((r) => r[k] === v); return q },
      in: (k: string, v: unknown[]) => { tests.push((r) => v.includes(r[k])); return q },
      update: (row: Row) => { write = { op: 'update', rows: [row], on: [], ignore: false }; return q },
      upsert: (rows: Row | Row[], o: { onConflict: string; ignoreDuplicates?: boolean }) => {
        write = { op: 'upsert', rows: [rows].flat(), on: o.onConflict.split(','), ignore: o.ignoreDuplicates ?? false }
        return q
      },
      maybeSingle: async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error } },
      then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no),
    }
    return q
  },
})
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { is_super_admin: superAdmin } }) }) }) }),
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: (o?: { actor: string }) => client(o ? 'me' : 'site') }))

import { GET, POST } from '../route'

const get = (poolId = POOL) => GET(new NextRequest(`http://localhost/api/admin/move-pool?poolId=${poolId}`))
const move = (over: object = {}) => POST(new NextRequest('http://localhost/api/admin/move-pool', {
  method: 'POST', body: JSON.stringify({ poolId: POOL, fromOrgId: DREWS, toOrgId: CURLEE, keep: [], ...over }),
}))
const pool = () => db.pools[0]
const orgRole = (org: string, person: string) => db.org_memberships.find((m) => m.org_id === org && m.user_id === person)?.role

beforeEach(() => {
  user = { id: ME }
  superAdmin = true
  log = []
  broken = null
  db = {
    pools: [{ id: POOL, name: 'Bowl Buster 2026', org_id: DREWS }],
    organizations: [{ id: DREWS, name: 'Drewsbracket' }, { id: CURLEE, name: 'Curlee Org' }],
    org_memberships: [
      { org_id: DREWS, user_id: ME, role: 'admin' }, { org_id: DREWS, user_id: DREW, role: 'admin' }, { org_id: DREWS, user_id: PLAYER, role: 'member' },
      { org_id: CURLEE, user_id: ME, role: 'admin' }, { org_id: CURLEE, user_id: DEREK, role: 'admin' },
    ],
    pool_memberships: [
      { pool_id: POOL, user_id: ME, role: 'commissioner', status: 'approved' },
      { pool_id: POOL, user_id: PLAYER, role: 'member', status: 'approved' },
      { pool_id: POOL, user_id: ASKING, role: 'member', status: 'pending' },
    ],
    profiles: [{ id: ME, display_name: 'Brandon' }, { id: DREW, display_name: 'Drew' }, { id: DEREK, display_name: 'Derek' }],
  }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('who may', () => {
  it('only the super admin, to look or to move', async () => {
    superAdmin = false
    expect((await get()).status).toBe(403)
    expect((await move()).status).toBe(403)
    user = null
    expect((await get()).status).toBe(401)
    expect((await move()).status).toBe(401)
    expect(log).toEqual([])
    expect(pool().org_id).toBe(DREWS)
  })
})

describe('GET: where it can go', () => {
  it('names the organization it is in, and who starts and stops for each other one', async () => {
    const res = await get()
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({
      from: { id: DREWS, name: 'Drewsbracket' },
      targets: [{ id: CURLEE, name: 'Curlee Org', starts: ['Derek'], stops: [{ userId: DREW, name: 'Drew' }] }],
    })
  })
  it('says so when a list cannot be read, rather than leaving someone out', async () => {
    broken = 'org_memberships'
    expect((await get()).status).toBe(500)
  })
  it('an unknown pool is a 404', async () => {
    expect((await get(DREW)).status).toBe(404)
    expect((await get('nope')).status).toBe(400)
  })
})

describe('POST: the move', () => {
  it('moves the pool, as the person who asked', async () => {
    const res = await move()
    expect(res.status).toBe(200)
    expect(pool().org_id).toBe(CURLEE)
    expect(log).toEqual(['site: upsert org_memberships', 'me: update pools'])
  })

  it('everyone approved in the pool joins the new organization; nobody leaves the old one, and no admin is demoted', async () => {
    await move()
    expect(orgRole(CURLEE, PLAYER)).toBe('member')
    expect(orgRole(CURLEE, ME)).toBe('admin')
    expect(orgRole(DREWS, PLAYER)).toBe('member')
    expect(orgRole(CURLEE, ASKING)).toBeUndefined()
    expect(orgRole(CURLEE, DREW)).toBeUndefined()
  })

  it('keeps who was ticked, as a commissioner, before the pool leaves', async () => {
    await move({ keep: [DREW] })
    expect(db.pool_memberships.find((m) => m.user_id === DREW)).toMatchObject({ role: 'commissioner', status: 'approved', approved_by: ME })
    expect(orgRole(CURLEE, DREW)).toBe('member')
    expect(log).toEqual(['site: upsert org_memberships', 'me: upsert pool_memberships', 'me: update pools'])
  })

  it('keeps nobody who was not about to stop running it', async () => {
    await move({ keep: [PLAYER, ASKING] })
    expect(db.pool_memberships.find((m) => m.user_id === PLAYER)?.role).toBe('member')
    expect(db.pool_memberships.find((m) => m.user_id === ASKING)?.status).toBe('pending')
    expect(pool().org_id).toBe(CURLEE)
  })

  it('refuses when the pool is no longer where the screen said', async () => {
    pool().org_id = CURLEE
    expect((await move({ toOrgId: DREWS })).status).toBe(409)
    expect(log).toEqual([])
    expect(pool().org_id).toBe(CURLEE)
  })

  it('refuses the organization it is in, an unknown one, and a request that makes no sense', async () => {
    expect((await move({ toOrgId: DREWS })).status).toBe(400)
    expect((await move({ toOrgId: POOL })).status).toBe(404)
    expect((await move({ keep: 'everyone' })).status).toBe(400)
    expect((await move({ poolId: 'x' })).status).toBe(400)
    expect(log).toEqual([])
  })

  it('a failure on the way leaves the pool where it was, and says so', async () => {
    for (const table of ['write:org_memberships', 'write:pool_memberships', 'write:pools']) {
      broken = table
      const res = await move({ keep: [DREW] })
      expect(res.status, table).toBe(500)
      expect((await res.json()).error).toMatch(/not moved/)
      expect(pool().org_id).toBe(DREWS)
    }
  })
})
