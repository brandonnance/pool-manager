import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PoolPeople } from '@/lib/pools/pool-people'
import { WhoRunsCard } from '../who-runs-card'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const writes: Array<{ table: string; op: string; row?: Record<string, unknown>; id?: unknown }> = []
let answer: { data: unknown; error: { message: string } | null }
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: (table: string) => {
      const write: (typeof writes)[number] = { table, op: '' }
      const q: Record<string, unknown> = {}
      const start = (op: string) => (row?: Record<string, unknown>) => { Object.assign(write, { op, row }); writes.push(write); return q }
      Object.assign(q, {
        insert: start('insert'), update: start('update'), delete: start('delete'),
        eq: (_: string, id: unknown) => { write.id = id; return q }, select: () => q,
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(answer).then(resolve),
      })
      return q
    },
  }),
}))

const people = (over: Partial<PoolPeople> = {}): PoolPeople => ({
  run: [
    { userId: 'drew', name: 'Drew', you: true, orgAdmin: true, membershipId: null, canRemove: false },
    { userId: 'ruth', name: 'Ruth', you: false, orgAdmin: false, membershipId: 'm-ruth', canRemove: true },
  ],
  asked: [], canAdd: [], invites: [], canChange: true, ...over,
})
const show = (over: Partial<PoolPeople> | null = {}) => render(<WhoRunsCard poolId="p1" orgId="o1" viewerId="drew" people={over && people(over)} />)
const press = (name: string | RegExp, inside: HTMLElement = document.body) => userEvent.click(within(inside).getByRole('button', { name }))
const ask = () => screen.getByRole('alertdialog')

beforeEach(() => { writes.length = 0; answer = { data: [{ id: 'x' }], error: null }; vi.clearAllMocks() })

describe('WhoRunsCard: the list', () => {
  it('says who each person is, and where organization admins are changed', () => {
    show()
    const [me, ruth] = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(me).toBe('DrewYouOrganization admin')
    expect(ruth).toMatch(/^RuthCommissioner/)
    expect(screen.getByRole('link', { name: /organization's members page/i })).toHaveAttribute('href', '/orgs/o1/members')
  })
  it('a commissioner who is not an organization admin has nothing to press', () => {
    show({ canChange: false, run: people().run.map((p) => ({ ...p, canRemove: false })) })
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText('Only an organization admin can add or remove commissioners.')).toBeInTheDocument()
  })
  it('says so when the list could not be read', () => {
    show(null)
    expect(screen.getByText('This list could not be read just now. Reload this page.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('WhoRunsCard: removing', () => {
  it('asks first, then takes the membership away', async () => {
    show()
    await press('Remove Ruth')
    expect(ask()).toHaveTextContent('Remove Ruth?')
    expect(writes).toEqual([])
    await press('Remove', ask())
    expect(writes).toEqual([{ table: 'pool_memberships', op: 'delete', row: undefined, id: 'm-ruth' }])
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Ruth no longer runs this pool'))
    expect(refresh).toHaveBeenCalled()
  })
  it('says so when the database changed nothing', async () => {
    answer = { data: [], error: null }
    show()
    await press('Remove Ruth')
    await press('Remove', ask())
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Nothing was changed. Reload this page and try again.'))
    expect(toast.success).not.toHaveBeenCalled()
  })
})

describe('WhoRunsCard: who asked', () => {
  it('makes someone a commissioner after asking', async () => {
    show({ asked: [{ membershipId: 'm-kim', name: 'Kim' }] })
    await press('Make Kim a commissioner')
    await press('Make commissioner', ask())
    expect(writes[0]).toMatchObject({ table: 'pool_memberships', op: 'update', id: 'm-kim', row: { role: 'commissioner', status: 'approved', approved_by: 'drew' } })
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Kim is now a commissioner'))
  })
  it('declines after asking', async () => {
    show({ asked: [{ membershipId: 'm-kim', name: 'Kim' }] })
    await press('Decline Kim')
    await press('Decline', ask())
    expect(writes[0]).toMatchObject({ op: 'delete', id: 'm-kim' })
  })
})

describe('WhoRunsCard: adding', () => {
  it('adds someone from the organization, and lifts a plain member of the pool', async () => {
    show({ canAdd: [{ userId: 'pat', name: 'Pat', membershipId: null }, { userId: 'lee', name: 'Lee', membershipId: 'm-lee' }] })
    await press('Add a commissioner')
    await press('Add Pat', screen.getByRole('dialog'))
    expect(writes[0]).toMatchObject({ op: 'insert', row: { pool_id: 'p1', user_id: 'pat', role: 'commissioner', status: 'approved', approved_by: 'drew' } })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await press('Add a commissioner')
    await press('Add Lee', screen.getByRole('dialog'))
    expect(writes[1]).toMatchObject({ op: 'update', id: 'm-lee', row: { role: 'commissioner' } })
  })
  it('makes an invite that works once, for a week', async () => {
    show()
    await press('Add a commissioner')
    expect(screen.getByRole('dialog')).toHaveTextContent('Nobody else is in this organization yet.')
    await press('Make an invite link', screen.getByRole('dialog'))
    const row = writes[0].row!
    expect(writes[0]).toMatchObject({ table: 'join_links', op: 'insert', row: { pool_id: 'p1', created_by: 'drew', max_uses: 1 } })
    expect(String(row.token)).toMatch(/^[0-9a-f]{32}$/)
    const days = (Date.parse(String(row.expires_at)) - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(6.9)
    expect(days).toBeLessThan(7.1)
  })
  it('copies an invite, and turns it off', async () => {
    const user = userEvent.setup()
    show({ invites: [{ id: 'i1', token: 'abc123', expiresAt: '2026-12-24T12:00:00Z' }] })
    await user.click(screen.getByRole('button', { name: 'Add a commissioner' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.queryByRole('button', { name: 'Make an invite link' })).not.toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: 'Copy link' }))
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/join/abc123`)
    await user.click(dialog.getByRole('button', { name: 'Turn it off' }))
    expect(writes[0]).toMatchObject({ table: 'join_links', op: 'delete', id: 'i1' })
  })
})
