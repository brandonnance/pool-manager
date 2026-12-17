import { beforeEach, expect, it, vi } from 'vitest'
import PoolMembersPage from '../page'

// The real ones throw too: nothing after them runs
const nav = vi.hoisted(() => ({
  redirect: vi.fn((to: string) => { throw new Error(`to ${to}`) }),
  notFound: vi.fn(() => { throw new Error('not found') }),
}))
vi.mock('next/navigation', () => ({ ...nav, useRouter: () => ({ refresh: vi.fn() }) }))
const permissions = vi.hoisted(() => ({ getPoolPermissions: vi.fn(async () => ({ isSuperAdmin: false, isOrgAdmin: false, isPoolCommissioner: false })) }))
vi.mock('@/lib/permissions', () => permissions)

let type: string
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { id: 'p1', org_id: 'o1', type, name: 'Pool' } }) }) }) }),
  }),
}))
const visit = () => PoolMembersPage({ params: Promise.resolve({ id: 'p1' }) })

beforeEach(() => { vi.clearAllMocks() })

it.each(['squares', 'bowl_buster', 'nfl_desperation'])('sends a %s pool to its Settings tab', async (t) => {
  type = t
  await expect(visit()).rejects.toThrow('to /pools/p1?tab=settings')
})

it.each(['march_madness', 'golf'])('keeps the page for %s, for its commissioner only', async (t) => {
  type = t
  await expect(visit()).rejects.toThrow('not found')
  expect(nav.redirect).not.toHaveBeenCalled()
})
