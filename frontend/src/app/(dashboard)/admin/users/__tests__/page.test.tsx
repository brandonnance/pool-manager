import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import AdminUsersPage from '../page'

vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new Error(`redirect ${to}`) },
  useRouter: () => ({ refresh: vi.fn() }),
}))

let isSuperAdmin: boolean
let holds: { data: unknown; error: { message: string } | null }
const asked = vi.fn()
const USERS = [
  { id: 'pat', display_name: 'Pat', email: 'pat@example.com', is_super_admin: false, deactivated_at: null, created_at: null },
  { id: 'dee', display_name: 'Dee', email: 'dee@example.com', is_super_admin: false, deactivated_at: null, created_at: null },
]
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'me' } } }) },
    from: (table: string) => {
      const b: Record<string, unknown> = { select: () => b, eq: () => b, order: () => b }
      b.single = async () => ({ data: { is_super_admin: isSuperAdmin } })
      b.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: table === 'profiles' ? USERS : [] }).then(resolve)
      return b
    },
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ rpc: async (fn: string) => { asked(fn); return holds } }) }))

const row = (name: string) => within(within(screen.getByRole('table')).getByText(name).closest('tr')!)

beforeEach(() => {
  vi.clearAllMocks()
  isSuperAdmin = true
  holds = { data: [{ user_id: 'dee', kind: 'runs', name: 'Farmers' }, { user_id: 'dee', kind: 'ran', name: 'Old Pool' }], error: null }
})

describe('Users page', () => {
  it('offers Delete only for an account the database says has nothing attached', async () => {
    render(await AdminUsersPage())
    expect(row('Pat').getByRole('button', { name: 'Delete' })).toBeInTheDocument()
    expect(row('Dee').queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    expect(row('Dee').getByText('Can’t be deleted. Runs Farmers. Helped set up Old Pool.')).toBeInTheDocument()
  })

  it('offers it for nobody when the database could not say', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    holds = { data: null, error: { message: 'down' } }
    render(await AdminUsersPage())
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('reads nothing with the server key for anyone else', async () => {
    isSuperAdmin = false
    await expect(AdminUsersPage()).rejects.toThrow('redirect /dashboard')
    expect(asked).not.toHaveBeenCalled()
  })
})
