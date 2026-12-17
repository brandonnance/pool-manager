import { beforeEach, describe, expect, it, vi } from 'vitest'

const after = vi.fn()
const sendMyLinks = vi.fn(async () => 'sent')
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: (fn: () => unknown) => after(fn) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ admin: true }) }))
vi.mock('@/lib/my-links', () => ({ sendMyLinks: (...args: unknown[]) => sendMyLinks(...(args as [])) }))

import { NextRequest } from 'next/server'

const post = async (body: unknown, ip = '1.1.1.1') => {
  const { POST } = await import('../route')
  return POST(new NextRequest('http://localhost/api/my-links', { method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': ip } }))
}

beforeEach(() => { vi.resetModules(); after.mockClear(); sendMyLinks.mockClear() })

describe('POST /api/my-links', () => {
  it('answers first and looks the address up afterwards, so the wait says nothing either', async () => {
    const res = await post({ email: ' Pat@Example.com ' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(sendMyLinks).not.toHaveBeenCalled()
    await after.mock.calls[0][0]()
    expect(sendMyLinks).toHaveBeenCalledWith({ admin: true }, 'pat@example.com')
  })

  it.each([undefined, '', 'pat', 'pat@', 'a b@c.d', 42, `${'a'.repeat(250)}@x.co`])('refuses %s as an address', async (email) => {
    const res = await post({ email })
    expect(res.status).toBe(400)
    expect(after).not.toHaveBeenCalled()
  })

  it('stops one address after 5 tries in a day, whether or not it is in a pool', async () => {
    for (let i = 0; i < 5; i++) expect((await post({ email: 'pat@example.com' }, `2.2.2.${i}`)).status).toBe(200)
    const res = await post({ email: 'PAT@example.com' }, '2.2.2.9')
    expect(res.status).toBe(429)
    expect((await res.json()).error).toMatch(/runs your pool/)
    expect(after).toHaveBeenCalledTimes(5)
  })

  it('stops one connection after 20 tries in an hour', async () => {
    for (let i = 0; i < 20; i++) expect((await post({ email: `p${i}@example.com` })).status).toBe(200)
    expect((await post({ email: 'p21@example.com' })).status).toBe(429)
    expect((await post({ email: 'p22@example.com' }, '3.3.3.3')).status).toBe(200)
  })
})
