import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import DashboardPage from '../page'

const ORG = { id: 'o1', name: 'Nance Pools' }
const pool = (id: string, name: string, type: string, status: string) => ({
  id, name, type, status, season_label: null, visibility: 'invite_only', archived_at: null, org_id: ORG.id, organizations: ORG,
})
const POOLS = [pool('b', 'Bowl Buster 2026', 'bowl_buster', 'open'), pool('s', 'CFP Squares', 'squares', 'open')]

const ROWS: Record<string, unknown[]> = {
  org_memberships: [{ role: 'member', org_id: ORG.id, organizations: ORG }],
  pool_memberships: POOLS.map((p) => ({ status: 'approved', role: 'member', pool_id: p.id, pools: p })),
  pools: [],
  bowl_pools: [{ pool_id: 'b', entries_open: true, lock_at: '2026-12-16T02:00:00Z' }],
}

/** Answers each table with its rows; "pending" counts are none. */
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from(table: string) {
      let rows = ROWS[table]
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'in', 'is', 'not']) b[m] = () => b
      b.eq = (_: string, value: unknown) => { if (value === 'pending') rows = []; return b }
      b.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve)
      return b
    },
  }),
}))

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-16T18:00:00Z'), toFake: ['Date'] }) })
afterEach(() => { vi.useRealTimers() })

describe('dashboard', () => {
  it('shows a locked Bowl Buster pool as In progress and leaves it out of the accepting-entries count', async () => {
    render(await DashboardPage())
    expect(within(screen.getByRole('link', { name: /Bowl Buster 2026/ })).getByText('In progress')).toBeInTheDocument()
    expect(within(screen.getByRole('link', { name: /CFP Squares/ })).getByText('Accepting entries')).toBeInTheDocument()
    expect(screen.getByText(/^\s*accepting entries$/).textContent).toBe('1 accepting entries')
  })
})
