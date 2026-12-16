import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { memoryAdmin, ndEntry, ndWeek, tokenOf, POOLS } from '@/lib/desperation/__tests__/memory-admin'
import * as route from '../route'

let db: ReturnType<typeof memoryAdmin>
const sendInviteEmails = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => 1))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => db.admin }))
vi.mock('@/lib/desperation/send', () => ({ sendInviteEmails }))
// The commissioner of this pool, signed in, who also plays as player 2
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'player2@example.com' } } }) },
    from: (table: string) => {
      const row = { profiles: { is_super_admin: false, display_name: 'Two' }, pool_memberships: { role: 'commissioner', status: 'approved' } }[table] ?? null
      const b = { select: () => b, eq: () => b, single: async () => ({ data: row }), maybeSingle: async () => ({ data: row }) }
      return b
    },
  }),
}))

const post = async (body: object) => {
  const res = await route.POST(new NextRequest('http://localhost/api/desperation/entries', { method: 'POST', body: JSON.stringify({ ndPoolId: 'nd1', ...body }) }))
  return { status: res.status, text: await res.text() }
}

beforeEach(() => {
  sendInviteEmails.mockClear()
  db = memoryAdmin({ ...POOLS, nd_weeks: [ndWeek(7)], nd_entries: [ndEntry(1), ndEntry(2)] })
})

describe('/api/desperation/entries', () => {
  it('has no way to list the players\' links', () => {
    expect('GET' in route).toBe(false)
  })

  it('emails a player their link again without showing it to the commissioner', async () => {
    const { status, text } = await post({ resendTo: ['e001'] })
    expect(status).toBe(200)
    expect(sendInviteEmails.mock.calls[0][4]).toEqual([expect.objectContaining({ access_token: tokenOf(1) })])
    expect(text).not.toContain(tokenOf(1))
    expect(JSON.parse(text)).toEqual({ success: true, sent: 1 })
  })

  it('answers "add me" without a link: the page shows the commissioner their own', async () => {
    const { status, text } = await post({ self: true })
    expect(status).toBe(200)
    expect(JSON.parse(text)).toEqual({ success: true, created: 0 })
  })
})
