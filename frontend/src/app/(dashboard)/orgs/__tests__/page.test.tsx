import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import OrgsPage from '../page'

let superAdmin = false
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new Error(`redirect ${to}`) },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => {
      const b: Record<string, unknown> = {}
      Object.assign(b, {
        select: () => b, eq: () => b,
        order: async () => ({ data: [{ id: 'm', role: 'admin', org_id: 'o1', organizations: { id: 'o1', name: 'Nance Pools', created_at: null } }] }),
        single: async () => ({ data: table === 'profiles' ? { is_super_admin: superAdmin } : null }),
      })
      return b
    },
  }),
}))

describe('/orgs', () => {
  it('sends the super admin home, where every organization is', async () => {
    superAdmin = true
    await expect(OrgsPage()).rejects.toThrow('redirect /dashboard')
  })
  it('lists a person\'s own organizations', async () => {
    superAdmin = false
    render(await OrgsPage())
    expect(screen.getByRole('link', { name: /Nance Pools/ })).toHaveAttribute('href', '/orgs/o1')
  })
})
