import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DeletePoolButton } from '../delete-pool-button'
import { makeFakeSupabase } from './fake-supabase'

const mockRefresh = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: mockRefresh }),
}))

let fake: ReturnType<typeof makeFakeSupabase>
vi.mock('@/lib/supabase/client', () => ({ createClient: () => fake.client }))

async function deletePool(poolType: string) {
  const user = userEvent.setup()
  render(<DeletePoolButton poolId="pool-1" poolName="Test Pool" poolType={poolType} orgId="org-1" />)
  await user.click(screen.getByTitle(/delete pool/i))
  await user.type(screen.getByPlaceholderText('DELETE'), 'DELETE')
  await user.click(screen.getByRole('button', { name: /delete pool permanently/i }))
}

const SQUARES_TABLES = { sq_pools: { id: 'sq-1' }, sq_games: [{ id: 'g1' }, { id: 'g2' }] }

describe('DeletePoolButton', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('squares: stops at a failing sq_games delete, says what failed and does not report success', async () => {
    fake = makeFakeSupabase({ 'sq_games:delete': { data: null, error: { message: 'boom' } } }, SQUARES_TABLES)
    await deletePool('squares')

    expect(await screen.findByText(/could not delete this pool's games/i)).toBeInTheDocument()
    expect(fake.calls.some(c => c.startsWith('sq_squares:delete'))).toBe(false)
    expect(fake.calls.some(c => c.startsWith('sq_pools:delete'))).toBe(false)
    expect(fake.calls.some(c => c.startsWith('pools:delete'))).toBe(false)
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('squares: a pools delete that RLS skipped (zero rows) is a failure, not success', async () => {
    fake = makeFakeSupabase({ 'pools:delete': { data: [], error: null } }, SQUARES_TABLES)
    await deletePool('squares')

    expect(await screen.findByText(/was not deleted/i)).toBeInTheDocument()
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('squares: a sq_pools delete that removed nothing stops before the pool row', async () => {
    fake = makeFakeSupabase({ 'sq_pools:delete': { data: [], error: null } }, SQUARES_TABLES)
    await deletePool('squares')

    expect(await screen.findByText(/could not delete this pool's squares setup/i)).toBeInTheDocument()
    expect(fake.calls.some(c => c.startsWith('pools:delete'))).toBe(false)
  })

  it('squares: success path still deletes everything and refreshes', async () => {
    fake = makeFakeSupabase({}, SQUARES_TABLES)
    await deletePool('squares')

    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
    expect(fake.calls.filter(c => c.includes(':delete')).map(c => c.split('.')[0])).toEqual([
      'sq_score_changes:delete',
      'sq_winners:delete',
      'sq_games:delete',
      'sq_squares:delete',
      'sq_pools:delete',
      'join_links:delete',
      'pool_memberships:delete',
      'audit_log:delete',
      'pools:delete',
    ])
  })

  it('nfl_desperation: makes exactly the calls it made before this change', async () => {
    fake = makeFakeSupabase()
    await deletePool('nfl_desperation')

    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
    expect(fake.calls).toEqual([
      'profiles:select("is_super_admin").eq("id","user-1").single',
      'org_memberships:select("role").eq("org_id","org-1").eq("user_id","user-1").single',
      'join_links:delete.eq("pool_id","pool-1")',
      'pool_memberships:delete.eq("pool_id","pool-1")',
      'audit_log:delete.eq("pool_id","pool-1")',
      'pools:delete.eq("id","pool-1")',
    ])
  })
})
