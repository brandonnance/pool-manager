import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DeleteOrgButton } from '../delete-org-button'
import { makeFakeSupabase } from '../../pools/__tests__/fake-supabase'

const mockPush = vi.fn()
const mockRefresh = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}))

let fake: ReturnType<typeof makeFakeSupabase>
vi.mock('@/lib/supabase/client', () => ({ createClient: () => fake.client }))

async function deleteOrg() {
  const user = userEvent.setup()
  render(<DeleteOrgButton orgId="org-1" orgName="Test Org" />)
  await user.click(screen.getByRole('button', { name: /^delete organization$/i }))
  await user.type(screen.getByPlaceholderText('Test Org'), 'Test Org')
  await user.click(screen.getByRole('button', { name: /delete organization permanently/i }))
}

const squaresOrg = {
  pools: [{ id: 'pool-1', name: '', type: 'squares' }],
  sq_pools: { id: 'sq-1' },
  sq_games: [{ id: 'g1' }],
}

describe('DeleteOrgButton delete steps', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('squares: stops at a failing sq_games delete, says what failed and does not navigate', async () => {
    fake = makeFakeSupabase({ 'sq_games:delete': { data: null, error: { message: 'boom' } } }, squaresOrg)
    await deleteOrg()

    expect(await screen.findByText(/could not delete the games of the squares pool "pool-1"/i)).toBeInTheDocument()
    expect(fake.calls.some(c => c.startsWith('sq_squares:delete'))).toBe(false)
    expect(fake.calls.some(c => c.startsWith('pools:delete'))).toBe(false)
    expect(fake.calls.some(c => c.startsWith('organizations:delete'))).toBe(false)
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('a failure on the second pool names that pool and says earlier data was already removed', async () => {
    fake = makeFakeSupabase({ 'sq_games:delete': { data: null, error: { message: 'boom' } } }, {
      ...squaresOrg,
      pools: [
        { id: 'p1', name: 'First Pool', type: 'nfl_desperation' },
        { id: 'p2', name: 'Second Pool', type: 'squares' },
      ],
    })
    await deleteOrg()

    expect(await screen.findByText(/the squares pool "Second Pool"/i)).toBeInTheDocument()
    expect(screen.getByText(/already removed.*press delete again/i)).toBeInTheDocument()
  })

  it('a failure before any pool step removed anything keeps the plain message', async () => {
    fake = makeFakeSupabase({ 'sq_games:select': { data: null, error: { message: 'boom' } } }, squaresOrg)
    await deleteOrg()

    expect(await screen.findByText(/could not delete the games of the squares pool/i)).toBeInTheDocument()
    expect(screen.queryByText(/already removed/i)).not.toBeInTheDocument()
  })

  it('an organizations delete error says earlier data was already removed', async () => {
    fake = makeFakeSupabase({ 'organizations:delete': { data: null, error: { message: 'boom' } } }, squaresOrg)
    await deleteOrg()

    expect(await screen.findByText(/organization itself could not be deleted/i)).toBeInTheDocument()
    expect(screen.getByText(/already removed.*press delete again/i)).toBeInTheDocument()
  })

  it('a first squares pool failing on its first delete does not claim data was removed', async () => {
    fake = makeFakeSupabase({ 'sq_score_changes:delete': { data: null, error: { message: 'boom' } } }, squaresOrg)
    await deleteOrg()

    expect(await screen.findByText(/could not delete the score changes of the squares pool/i)).toBeInTheDocument()
    expect(screen.queryByText(/already removed/i)).not.toBeInTheDocument()
  })

  it('an organizations delete that RLS skipped (zero rows) is a failure, not success', async () => {
    fake = makeFakeSupabase({ 'organizations:delete': { data: [], error: null } }, squaresOrg)
    await deleteOrg()

    expect(await screen.findByText(/the organization was not deleted/i)).toBeInTheDocument()
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('a pools delete that removed fewer pools than the org has is a failure', async () => {
    fake = makeFakeSupabase({ 'pools:delete': { data: [], error: null } }, squaresOrg)
    await deleteOrg()

    expect(await screen.findByText(/pools were not deleted/i)).toBeInTheDocument()
    expect(fake.calls.some(c => c.startsWith('organizations:delete'))).toBe(false)
  })

  it('nfl_desperation: makes exactly the calls it made before this change', async () => {
    fake = makeFakeSupabase({}, { pools: [{ id: 'pool-1', type: 'nfl_desperation' }] })
    await deleteOrg()

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/orgs'))
    expect(fake.calls).toEqual([
      'profiles:select("is_super_admin").eq("id","user-1").single',
      'pools:select("id, name, type").eq("org_id","org-1")',
      'pool_memberships:delete.eq("pool_id","pool-1")',
      'join_links:delete.eq("pool_id","pool-1")',
      'audit_log:delete.eq("pool_id","pool-1")',
      'pools:delete.eq("org_id","org-1")',
      'org_memberships:delete.eq("org_id","org-1")',
      'audit_log:delete.eq("org_id","org-1")',
      'organizations:delete.eq("id","org-1")',
    ])
  })
})
