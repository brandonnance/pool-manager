import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { whoWrites } from '@/lib/supabase/__tests__/who-writes'

const ME = '11111111-1111-4111-8111-111111111111'
const PERSON = '22222222-2222-4222-8222-222222222222'
const OTHER_SUPER = '33333333-3333-4333-8333-333333333333'

type Profile = { id: string; is_super_admin: boolean; deactivated_at: string | null }
let user: { id: string } | null
let profiles: Profile[]
/** Whether each person's sign-in is blocked, as the sign-in service has it. */
let blocked: Record<string, string>
let failBlock: boolean
let failStamp: boolean
/** What the database's delete_account() answers, and each time it was asked: for whom, by whom. */
let deletion: { data: string | null; error: { message: string } | null }
let deletions: string[]
let spy: ReturnType<typeof whoWrites>

const profileTable = () => ({
  from: () => {
    let id: unknown
    let values: Partial<Profile> | null = null
    const run = () => {
      if (values && failStamp) return { data: null, error: { message: 'profiles update failed' } }
      const row = profiles.find((p) => p.id === id) ?? null
      if (row && values) Object.assign(row, values)
      return { data: row, error: null }
    }
    const b = {
      select: () => b,
      update: (v: Partial<Profile>) => { values = v; return b },
      eq: (_: string, v: unknown) => { id = v; return b },
      maybeSingle: async () => run(),
    }
    return b
  },
})

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) }, ...profileTable() }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: (options?: { actor: string }) => ({
    ...spy.clientFor(options),
    rpc: async (fn: string, args: { p_user_id: string }) => {
      deletions.push(`${options?.actor ?? 'site'}: ${fn} ${args.p_user_id}`)
      return deletion
    },
    auth: {
      admin: {
        updateUserById: async (id: string, { ban_duration }: { ban_duration: string }) => {
          if (failBlock) return { error: { message: 'auth is down' } }
          blocked[id] = ban_duration
          return { error: null }
        },
      },
    },
  }),
}))

import { POST } from '../route'

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/admin/users', { method: 'POST', body: JSON.stringify(body) }))
const person = () => profiles.find((p) => p.id === PERSON)!

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  user = { id: ME }
  profiles = [
    { id: ME, is_super_admin: true, deactivated_at: null },
    { id: PERSON, is_super_admin: false, deactivated_at: null },
    { id: OTHER_SUPER, is_super_admin: true, deactivated_at: null },
  ]
  blocked = {}
  failBlock = false
  failStamp = false
  deletion = { data: 'deleted', error: null }
  deletions = []
  spy = whoWrites(profileTable)
})

describe('POST /api/admin/users', () => {
  it('deactivating blocks the sign-in itself, not only the pages', async () => {
    const res = await post({ userId: PERSON, action: 'deactivate' })
    expect(res.status).toBe(200)
    expect(blocked[PERSON]).toBe('876000h')
    expect(person().deactivated_at).toEqual(expect.any(String))
    // The change history names who did it
    expect(spy.writes).toEqual([`${ME}: update profiles`])
  })

  it('reactivating lets them sign in again', async () => {
    person().deactivated_at = '2026-09-06T22:41:02Z'
    blocked[PERSON] = '876000h'
    const res = await post({ userId: PERSON, action: 'reactivate' })
    expect(res.status).toBe(200)
    expect(blocked[PERSON]).toBe('none')
    expect(person().deactivated_at).toBeNull()
  })

  it('marks nobody deactivated when the sign-in could not be blocked', async () => {
    failBlock = true
    const res = await post({ userId: PERSON, action: 'deactivate' })
    expect(res.status).toBe(502)
    expect(person().deactivated_at).toBeNull()
  })

  it('takes the block back when the mark could not be saved', async () => {
    failStamp = true
    const res = await post({ userId: PERSON, action: 'deactivate' })
    expect(res.status).toBe(500)
    expect(blocked[PERSON]).toBe('none')
  })

  it('keeps them blocked when a reactivation could not be saved', async () => {
    person().deactivated_at = '2026-09-06T22:41:02Z'
    failStamp = true
    const res = await post({ userId: PERSON, action: 'reactivate' })
    expect(res.status).toBe(500)
    expect(blocked[PERSON]).toBe('876000h')
  })

  it.each([[ME, 'yourself'], [OTHER_SUPER, 'another super admin']])('refuses to deactivate %s (%s)', async (userId) => {
    const res = await post({ userId, action: 'deactivate' })
    expect(res.status).toBe(409)
    expect(blocked).toEqual({})
  })

  it('refuses anyone who is not a super admin, and anyone signed out', async () => {
    profiles[0].is_super_admin = false
    expect((await post({ userId: PERSON, action: 'deactivate' })).status).toBe(403)
    user = null
    expect((await post({ userId: PERSON, action: 'deactivate' })).status).toBe(401)
    expect(blocked).toEqual({})
    expect(person().deactivated_at).toBeNull()
  })

  it('refuses an unknown person, an unknown action and an empty request', async () => {
    expect((await post({ userId: '99999999-9999-4999-8999-999999999999', action: 'deactivate' })).status).toBe(404)
    expect((await post({ userId: PERSON, action: 'erase' })).status).toBe(400)
    expect((await post(null)).status).toBe(400)
    expect(blocked).toEqual({})
  })
})

describe('POST /api/admin/users, deleting', () => {
  it('asks the database to delete the account, in the name of whoever pressed the button', async () => {
    const res = await post({ userId: PERSON, action: 'delete' })
    expect(res.status).toBe(200)
    expect(deletions).toEqual([`${ME}: delete_account ${PERSON}`])
  })

  it('says why when something is attached to the account, and deletes nothing itself', async () => {
    deletion = { data: 'holds', error: null }
    const res = await post({ userId: PERSON, action: 'delete' })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('Nothing was deleted: this account runs something or has an entry. Reload the page to see what.')
    expect(spy.writes).toEqual([])
    expect(blocked).toEqual({})
  })

  it('says so when the account is already gone', async () => {
    deletion = { data: 'gone', error: null }
    expect((await post({ userId: PERSON, action: 'delete' })).status).toBe(404)
  })

  it('never reports a deletion the database did not confirm', async () => {
    for (const answer of [{ data: null, error: { message: 'connection lost' } }, { data: null, error: null }]) {
      deletion = answer
      const res = await post({ userId: PERSON, action: 'delete' })
      expect(res.status).toBe(500)
      expect((await res.json()).error).toBe('That did not go through. Reload the page, and try again if they are still listed.')
    }
  })

  it.each([[ME, 'yourself'], [OTHER_SUPER, 'another super admin']])('refuses to delete %s (%s)', async (userId) => {
    const res = await post({ userId, action: 'delete' })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('A super admin cannot be deleted.')
    expect(deletions).toEqual([])
  })

  it('refuses anyone who is not a super admin, and anyone signed out', async () => {
    profiles[0].is_super_admin = false
    expect((await post({ userId: PERSON, action: 'delete' })).status).toBe(403)
    user = null
    expect((await post({ userId: PERSON, action: 'delete' })).status).toBe(401)
    expect(deletions).toEqual([])
  })
})
