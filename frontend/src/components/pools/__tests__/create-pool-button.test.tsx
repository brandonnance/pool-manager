import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CreatePoolButton } from '../create-pool-button'
import { makeFakeSupabase } from './fake-supabase'

const mockPush = vi.fn()
const mockRefresh = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}))

let fake: ReturnType<typeof makeFakeSupabase>
vi.mock('@/lib/supabase/client', () => ({ createClient: () => fake.client }))

vi.mock('@/lib/site-settings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/site-settings')>()),
  getEnabledPoolTypes: vi.fn().mockResolvedValue({
    squares: true, golf: true, march_madness: true, nfl_desperation: true, bowl_buster: true,
  }),
}))
vi.mock('@/lib/slug', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/slug')>()),
  checkSlugAvailability: vi.fn().mockResolvedValue(true),
}))

// jsdom has no ResizeObserver, which the Switch in the form needs
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

async function createPool(poolType: 'squares' | 'nfl_desperation', options: { singleGame?: boolean } = {}) {
  const user = userEvent.setup()
  render(<CreatePoolButton orgId="org-1" />)
  await user.click(screen.getByRole('button', { name: /^create pool$/i }))
  if (poolType === 'nfl_desperation') {
    await user.click(await screen.findByRole('button', { name: /nfl desperation/i }))
  }
  if (options.singleGame) {
    await user.click(await screen.findByRole('button', { name: /single game/i }))
  }
  await user.type(await screen.findByLabelText(/pool name/i), 'Test Pool')
  // the slug is checked 500ms after typing; the submit button waits for it
  const submit = screen.getByRole('button', { name: /^create pool$/i, hidden: false })
  await waitFor(() => expect(submit).not.toBeDisabled())
  await user.click(submit)
}

const POOL_ROW = { data: { id: 'pool-1' }, error: null }
const failure = (message: string) => ({ data: null, error: { message } })

describe('CreatePoolButton', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('squares: a failing sq_pools insert removes the pools row and shows the original error', async () => {
    fake = makeFakeSupabase({
      'pools:insert': POOL_ROW,
      'sq_pools:insert': failure('slug taken'),
    })
    await createPool('squares')

    expect(await screen.findByText('slug taken')).toBeInTheDocument()
    expect(fake.calls.filter(c => c.startsWith('pools:delete'))).toEqual(['pools:delete.eq("id","pool-1")'])
    expect(fake.calls.some(c => c.startsWith('sq_games:'))).toBe(false)
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('squares: a failing games insert removes games, the sq_pools row and the pools row in that order', async () => {
    fake = makeFakeSupabase({
      'pools:insert': POOL_ROW,
      'sq_pools:insert': { data: { id: 'sq-1' }, error: null },
      'sq_games:insert': failure('games exploded'),
    })
    await createPool('squares')

    expect(await screen.findByText('games exploded')).toBeInTheDocument()
    const deletes = fake.calls.filter(c => c.includes(':delete'))
    expect(deletes).toEqual([
      'sq_games:delete.eq("sq_pool_id","sq-1")',
      'sq_pools:delete.eq("id","sq-1")',
      'pools:delete.eq("id","pool-1")',
    ])
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('squares single game: a failing game insert removes the game, the sq_pools row and the pools row in that order', async () => {
    fake = makeFakeSupabase({
      'pools:insert': POOL_ROW,
      'sq_pools:insert': { data: { id: 'sq-1' }, error: null },
      'sq_games:insert': failure('game exploded'),
    })
    await createPool('squares', { singleGame: true })

    expect(await screen.findByText('game exploded')).toBeInTheDocument()
    expect(screen.queryByText(/half-made pool may remain/i)).not.toBeInTheDocument()
    // The single game's own insert, not the playoff template
    expect(fake.calls.filter(c => c.startsWith('sq_games:insert'))).toEqual([
      expect.stringMatching(/^sq_games:insert\(\{"sq_pool_id":"sq-1".*"round":"single_game".*\}\)$/),
    ])
    expect(fake.calls.filter(c => c.includes(':delete'))).toEqual([
      'sq_games:delete.eq("sq_pool_id","sq-1")',
      'sq_pools:delete.eq("id","sq-1")',
      'pools:delete.eq("id","pool-1")',
    ])
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('squares: when the cleanup fails too, shows the original error and says a half-made pool may remain', async () => {
    fake = makeFakeSupabase({
      'pools:insert': POOL_ROW,
      'sq_pools:insert': failure('slug taken'),
      'pools:delete': failure('rls'),
    })
    await createPool('squares')

    expect(await screen.findByText(/slug taken/)).toBeInTheDocument()
    expect(screen.getByText(/half-made pool may remain/i)).toBeInTheDocument()
  })

  it('squares: success path inserts and navigates without deleting anything', async () => {
    fake = makeFakeSpy()
    await createPool('squares')

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/pools/pool-1'))
    expect(fake.calls.some(c => c.includes(':delete'))).toBe(false)
  })

  it('nfl_desperation: makes exactly the calls it made before this change', async () => {
    fake = makeFakeSupabase({ 'pools:insert': POOL_ROW })
    await createPool('nfl_desperation')

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/pools/pool-1'))
    expect(fake.calls).toEqual([
      expect.stringMatching(/^pools:insert\(.*"type":"nfl_desperation".*"status":"open".*\)\.select\.single$/),
      expect.stringMatching(/^nd_pools:insert\(\{"pool_id":"pool-1","season_year":\d+,"public_slug":"test-pool"\}\)$/),
    ])
  })

  it('nfl_desperation: a failing nd_pools insert shows the error and deletes nothing', async () => {
    fake = makeFakeSupabase({ 'pools:insert': POOL_ROW, 'nd_pools:insert': failure('nd failed') })
    await createPool('nfl_desperation')

    expect(await screen.findByText('nd failed')).toBeInTheDocument()
    expect(fake.calls.some(c => c.includes(':delete'))).toBe(false)
  })
})

function makeFakeSpy() {
  return makeFakeSupabase({
    'pools:insert': POOL_ROW,
    'sq_pools:insert': { data: { id: 'sq-1' }, error: null },
    'sq_games:insert': { data: null, error: null },
  })
}
