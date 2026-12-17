import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { findAnyone } from '@/lib/data/find-people'
import { POST } from '../route'

let user: { id: string } | null
let profile: { is_super_admin: boolean } | null
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }) }) }),
  }),
}))
vi.mock('@/lib/data/find-people', () => ({ findAnyone: vi.fn() }))
const post = (body: unknown) => POST(new NextRequest('http://x/api/admin/people', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))

beforeEach(() => {
  user = { id: 'u1' }
  profile = { is_super_admin: true }
  vi.mocked(findAnyone).mockReset().mockResolvedValue({ people: [], more: 0 })
})

describe('POST /api/admin/people', () => {
  it('searches for a super admin, and the reply is never cached', async () => {
    const res = await post({ q: 'sam' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ people: [], more: 0 })
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(findAnyone).toHaveBeenCalledWith('sam')
  })
  it('reads nothing for anyone else', async () => {
    user = null
    expect((await post({ q: 'sam' })).status).toBe(401)
    user = { id: 'u2' }
    for (const p of [{ is_super_admin: false }, null]) {
      profile = p
      expect((await post({ q: 'sam' })).status).toBe(403)
    }
    expect(findAnyone).not.toHaveBeenCalled()
  })
  it('refuses a body without text, or an endless one', async () => {
    for (const body of ['nope', {}, { q: 5 }, { q: 'a'.repeat(101) }]) expect((await post(body)).status).toBe(400)
  })
  it('says so when the lists cannot be read, without logging what was typed', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(findAnyone).mockRejectedValue(new Error('nd_entries: down'))
    const res = await post({ q: 'secret name' })
    expect(res.status).toBe(500)
    expect(log.mock.calls.flat().join(' ')).not.toMatch(/secret/)
    log.mockRestore()
  })
})
