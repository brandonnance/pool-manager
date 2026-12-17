import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { whoWrites } from '@/lib/supabase/__tests__/who-writes'
import { memoryAdmin, ndEntry, ndWeek, tokenOf, POOLS } from '@/lib/desperation/__tests__/memory-admin'
import * as route from '../route'

let db: ReturnType<typeof memoryAdmin>
let spy: ReturnType<typeof whoWrites>
const sendInviteEmails = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => 1))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: (options?: { actor: string }) => spy.clientFor(options) }))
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
  spy = whoWrites(() => db.admin)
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

describe('who a change is made for (the change history names them)', () => {
  const send = (method: 'PATCH' | 'DELETE', body: object) =>
    route[method](new NextRequest('http://localhost/api/desperation/entries', { method, body: JSON.stringify({ ndPoolId: 'nd1', entryIds: ['e001'], ...body }) }))
  /** The first thing `sendInviteEmails` is given writes `invite_sent_at` for each person. */
  const stampedBy = () => {
    spy.writes.length = 0
    ;(sendInviteEmails.mock.calls[0][0] as { from: (t: string) => { update: (v: object) => unknown } }).from('nd_entries').update({})
    return spy.writes
  }

  it('adding people is the commissioner, once: the invites that follow are part of it', async () => {
    const { status, text } = await post({ emails: ['new1@example.com', 'new2@example.com'] })
    expect([status, JSON.parse(text).created]).toEqual([200, 2])
    expect(spy.writes).toEqual(['u1: insert nd_entries'])
    expect(stampedBy()).toEqual(['site: update nd_entries'])
  })

  it('emailing a link again is the commissioner', async () => {
    await post({ resendTo: ['e001'] })
    expect(stampedBy()).toEqual(['u1: update nd_entries'])
  })

  it('turning a link off and removing someone are the commissioner', async () => {
    expect((await send('PATCH', { active: false })).status).toBe(200)
    expect((await send('DELETE', {})).status).toBe(200)
    expect(spy.writes).toEqual(['u1: update nd_entries', 'u1: delete nd_entries'])
  })
})
