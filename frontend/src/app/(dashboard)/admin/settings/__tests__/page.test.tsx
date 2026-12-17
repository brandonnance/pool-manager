import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import AdminSettingsPage from '../page'

vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new Error(`redirect ${to}`) },
  useRouter: () => ({ refresh: vi.fn() }),
}))

let isSuperAdmin = true
// A row saved before the two newest types existed: the page must fill them in
const SETTINGS = [
  { key: 'enabled_pool_types', value: { squares: true, golf: false, march_madness: false } },
  { key: 'nfl_playoff_games', value: [{ name: 'Wild Card 1', round: 'wild_card', display_order: 1 }] },
]
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from(table: string) {
      let rows: unknown[] = table === 'site_settings' ? SETTINGS : [{ is_super_admin: isSuperAdmin }]
      const b: Record<string, unknown> = { select: () => b }
      b.eq = (column: string, value: unknown) => {
        if (column === 'key') rows = SETTINGS.filter((s) => s.key === value)
        return b
      }
      b.single = b.maybeSingle = async () => ({ data: rows[0] ?? null, error: null })
      b.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve)
      return b
    },
  }),
}))

describe('Site Settings page', () => {
  it('lists all five pool types, the two newest off when the stored row does not name them', async () => {
    render(await AdminSettingsPage())
    expect(screen.getAllByRole('switch')).toHaveLength(5)
    expect(screen.getByLabelText('Bowl Buster')).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByLabelText('Squares')).toHaveAttribute('aria-checked', 'true')
  })

  it('no longer shows the NFL games template, which nothing used', async () => {
    render(await AdminSettingsPage())
    expect(screen.queryByText(/NFL Playoff Games/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Wild Card 1')).not.toBeInTheDocument()
  })

  it('sends anyone else to the dashboard', async () => {
    isSuperAdmin = false
    await expect(AdminSettingsPage()).rejects.toThrow('redirect /dashboard')
    isSuperAdmin = true
  })
})
