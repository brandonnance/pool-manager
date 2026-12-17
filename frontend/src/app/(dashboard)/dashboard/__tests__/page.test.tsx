import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import DashboardPage from '../page'
import { getSiteHome } from '@/lib/data/site-home'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))

vi.mock('@/lib/data/site-home', () => ({ getSiteHome: vi.fn(async () => ({ needs: [], moments: [], orgs: [], scores: [], unsentEmails: 0, changes: [] })) }))

const ORG = { id: 'o1', name: 'Nance Pools' }
const pool = (id: string, name: string, type: string, status: string, over: Record<string, unknown> = {}) => ({
  id, name, type, status, season_label: null, visibility: 'invite_only', archived_at: null, org_id: ORG.id, organizations: ORG, ...over,
})
const BOWL = pool('b', 'Bowl Buster 2026', 'bowl_buster', 'open')
const SQUARES = pool('s', 'CFP Squares', 'squares', 'open')
const joined = (p: ReturnType<typeof pool>, role = 'member', status = 'approved') =>
  ({ user_id: 'u1', status, role, pool_id: p.id, pools: p })
const inOrg = (role: string) => ({ user_id: 'u1', role, org_id: ORG.id, organizations: ORG })

type Row = Record<string, unknown>
let user: Row
let rows: Record<string, Row[]>
let broken: string[]

/** A small stand-in for both clients: eq, in and is are applied for real to the columns a row has. */
const client = () => ({
  auth: { getUser: async () => ({ data: { user } }) },
  from(table: string) {
    let found = rows[table] ?? []
    const b: Record<string, unknown> = { select: () => b, not: () => b }
    b.eq = (column: string, value: unknown) => { found = found.filter((r) => !(column in r) || r[column] === value); return b }
    b.is = b.eq
    b.in = (column: string, values: unknown[]) => { found = found.filter((r) => !(column in r) || values.includes(r[column])); return b }
    b.maybeSingle = () => Promise.resolve(broken.includes(table) ? { data: null, error: { message: 'down' } } : { data: found[0] ?? null, error: null })
    b.then = (resolve: (v: unknown) => unknown) =>
      Promise.resolve(broken.includes(table) ? { data: null, error: { message: 'down' } } : { data: found, error: null }).then(resolve)
    return b
  },
})
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => client() }))

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-16T18:00:00Z'), toFake: ['Date'] })
  broken = []
  user = { id: 'u1', email: 'Pat@Example.com', email_confirmed_at: '2026-12-10T20:16:00Z' }
  rows = {
    org_memberships: [inOrg('member')],
    pool_memberships: [joined(BOWL), joined(SQUARES)],
    pools: [BOWL, SQUARES],
    bowl_pools: [{ pool_id: 'b', entries_open: true, lock_at: '2026-12-16T02:00:00Z' }],
  }
})
afterEach(() => { vi.useRealTimers() })

const tally = (words: RegExp) => screen.getByText(words).textContent

describe('dashboard', () => {
  it('shows a locked Bowl Buster pool as In progress and leaves it out of the accepting-entries count', async () => {
    render(await DashboardPage())
    expect(within(screen.getByRole('link', { name: /Bowl Buster 2026/ })).getByText('In progress')).toBeInTheDocument()
    expect(within(screen.getByRole('link', { name: /CFP Squares/ })).getByText('Accepting entries')).toBeInTheDocument()
    expect(tally(/^\s*accepting entries$/)).toBe('1 accepting entries')
  })

  describe('pools an organization admin runs without being on their list', () => {
    beforeEach(() => {
      rows.org_memberships = [inOrg('admin')]
      rows.pool_memberships = [joined(SQUARES, 'commissioner')]
    })

    it('lists them, counts them, and does not offer to join', async () => {
      rows.pools = [{ ...BOWL, visibility: 'open_to_org' }, SQUARES]
      render(await DashboardPage())
      const row = screen.getByRole('link', { name: /Bowl Buster 2026/ })
      expect(row).toHaveAttribute('href', '/pools/b')
      expect(within(row).queryByText('Join')).not.toBeInTheDocument()
      expect(screen.getAllByRole('link', { name: /CFP Squares/ })).toHaveLength(1)
      expect(tally(/^\s*total$/)).toBe('2 total')
      expect(screen.queryByText(/open to join/)).not.toBeInTheDocument()
    })

    it('leaves archived ones off', async () => {
      rows.pools = [{ ...BOWL, archived_at: '2026-12-01T00:00:00Z' }, SQUARES]
      render(await DashboardPage())
      expect(screen.queryByText('Bowl Buster 2026')).not.toBeInTheDocument()
    })

    it('shows how many people are waiting on one', async () => {
      rows.pool_memberships.push({ user_id: 'u2', status: 'pending', role: 'member', pool_id: 'b', pools: BOWL })
      render(await DashboardPage())
      expect(within(screen.getByRole('link', { name: /Bowl Buster 2026/ })).getByText('1 pending')).toBeInTheDocument()
    })
  })

  it('does not show a plain member the pools of their organization they are not in', async () => {
    rows.pool_memberships = [joined(SQUARES)]
    render(await DashboardPage())
    expect(screen.queryByText('Bowl Buster 2026')).not.toBeInTheDocument()
  })

  describe('a player who made an account they did not need', () => {
    beforeEach(() => {
      rows = {
        bowl_entrants: [
          { email: 'pat@example.com', active: true, bowl_pools: { public_slug: 'bowl-2026', pools: BOWL } },
          { email: 'someone@example.com', active: true, bowl_pools: { public_slug: 'other', pools: pool('x', 'Not Yours', 'bowl_buster', 'open') } },
        ],
        nd_entries: [
          { email: 'pat@example.com', active: true, nd_pools: { public_slug: 'nd-2026', pools: pool('n', 'NFL Desperation 2026', 'nfl_desperation', 'open') } },
        ],
      }
    })

    it('names the pools they are in, links to each public page, and says where their picks are', async () => {
      render(await DashboardPage())
      expect(screen.getByRole('heading', { name: 'You don’t need an account to play' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: /Bowl Buster 2026/ })).toHaveAttribute('href', '/bowls/bowl-2026')
      expect(screen.getByRole('link', { name: /NFL Desperation 2026/ })).toHaveAttribute('href', '/desperation/nd-2026')
      expect(screen.getByText(/private link we emailed to/)).toHaveTextContent('Pat@Example.com')
      expect(screen.queryByText('Not Yours')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Create Organization' })).toBeInTheDocument()
      expect(screen.queryByText(/^\s*total$/)).not.toBeInTheDocument()
    })

    it('never puts a private link or its token on the page', async () => {
      rows.bowl_entrants[0].access_token = 'SECRET-TOKEN'
      const { container } = render(await DashboardPage())
      expect(container.innerHTML).not.toContain('SECRET-TOKEN')
      expect(container.innerHTML).not.toContain('/e/')
    })

    it('looks nothing up for an email nobody has confirmed', async () => {
      user.email_confirmed_at = null
      render(await DashboardPage())
      expect(screen.queryByText('Bowl Buster 2026')).not.toBeInTheDocument()
      expect(screen.getByText(/link your commissioner shared/)).toBeInTheDocument()
    })

    it('leaves out a pool that is archived or where they were turned off', async () => {
      rows.bowl_entrants[0].active = false
      rows.nd_entries = [{ email: 'pat@example.com', active: true, nd_pools: { public_slug: 'nd-2025', pools: pool('old', 'Last Year', 'nfl_desperation', 'completed', { archived_at: '2026-03-01T00:00:00Z' }) } }]
      render(await DashboardPage())
      expect(screen.queryByText('Bowl Buster 2026')).not.toBeInTheDocument()
      expect(screen.queryByText('Last Year')).not.toBeInTheDocument()
    })

    it('still opens when the lookup fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      broken = ['bowl_entrants', 'nd_entries']
      render(await DashboardPage())
      expect(screen.getByText(/link your commissioner shared/)).toBeInTheDocument()
    })
  })
})

describe('the super admin', () => {
  beforeEach(() => { vi.mocked(getSiteHome).mockClear() })
  it('gets the home page for the whole site', async () => {
    rows.profiles = [{ id: 'u1', is_super_admin: true }]
    render(await DashboardPage())
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument()
    expect(getSiteHome).toHaveBeenCalledWith('u1', expect.any(Date))
  })
  it('nobody else does, and nothing is read for them, even when the profile cannot be read', async () => {
    rows.profiles = [{ id: 'u1', is_super_admin: false }]
    const { unmount } = render(await DashboardPage())
    expect(screen.getByRole('heading', { name: 'Your pools' })).toBeInTheDocument()
    unmount()
    broken = ['profiles']
    render(await DashboardPage())
    expect(screen.getByRole('heading', { name: 'Your pools' })).toBeInTheDocument()
    expect(getSiteHome).not.toHaveBeenCalled()
  })
})
