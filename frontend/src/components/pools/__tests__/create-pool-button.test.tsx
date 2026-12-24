import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CreatePoolButton } from '../create-pool-button'
import { getEnabledPoolTypes } from '@/lib/site-settings'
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

const CARD = { squares: /^squares/i, nfl_desperation: /^nfl desperation/i, bowl_buster: /^bowl buster/i }

/** Opens the window and presses the card for this kind of pool */
async function openAt(poolType: keyof typeof CARD) {
  const user = userEvent.setup()
  render(<CreatePoolButton orgId="org-1" />)
  await user.click(screen.getByRole('button', { name: /^create pool$/i }))
  await user.click(await screen.findByRole('button', { name: CARD[poolType] }))
  return user
}

async function submit(user: ReturnType<typeof userEvent.setup>) {
  // the link is checked 500ms after typing; the button waits for it
  const button = screen.getByRole('button', { name: /^create pool$/i })
  await waitFor(() => expect(button).not.toBeDisabled())
  await user.click(button)
}

async function createPool(poolType: keyof typeof CARD, options: { singleGame?: boolean; name?: string } = {}) {
  const user = await openAt(poolType)
  if (options.singleGame) {
    await user.click(await screen.findByRole('button', { name: /^one game/i }))
  }
  await user.type(await screen.findByLabelText(/pool name/i), options.name ?? 'Test Pool')
  await submit(user)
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
    expect(fake.calls[0]).not.toContain('season_label')
  })

  it('nfl_desperation: a failing nd_pools insert shows the error and deletes nothing', async () => {
    fake = makeFakeSupabase({ 'pools:insert': POOL_ROW, 'nd_pools:insert': failure('nd failed') })
    await createPool('nfl_desperation')

    expect(await screen.findByText('nd failed')).toBeInTheDocument()
    expect(fake.calls.some(c => c.includes(':delete'))).toBe(false)
  })
})

describe('the two steps', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fake = makeFakeSpy()
  })

  it('asks what kind of pool first, and shows a type that is switched off as Coming soon', async () => {
    vi.mocked(getEnabledPoolTypes).mockResolvedValueOnce({
      squares: true, golf: false, march_madness: false, nfl_desperation: true, bowl_buster: true,
    })
    const user = userEvent.setup()
    render(<CreatePoolButton orgId="org-1" />)
    await user.click(screen.getByRole('button', { name: /^create pool$/i }))

    expect(await screen.findByText('What kind of pool?')).toBeInTheDocument()
    const golf = screen.getByRole('button', { name: /^golf/i })
    expect(golf).toBeDisabled()
    expect(golf).toHaveTextContent('Coming soon')
    expect(screen.getByRole('button', { name: /^march madness blind draw/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: CARD.bowl_buster })).not.toBeDisabled()
    expect(screen.queryByLabelText(/pool name/i)).not.toBeInTheDocument()
  })

  it('then shows only that kind of pool, with Back to the cards', async () => {
    const user = await openAt('bowl_buster')
    expect(screen.getByRole('heading', { name: 'Bowl Buster' })).toBeInTheDocument()
    expect(screen.queryByText(/which games/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /back/i }))
    expect(screen.getByText('What kind of pool?')).toBeInTheDocument()
  })

  const moment = (name: string) => screen.getByRole('button', { name })
  async function oneGame() {
    fake = makeFakeSpy()
    const user = await openAt('squares')
    expect(screen.queryByText('When is a winner picked?')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^one game/i }))
    return user
  }

  it('one game: all four quarters count unless changed, and the final cannot be turned off', async () => {
    const user = await oneGame()
    expect(screen.getByText('When is a winner picked?')).toBeInTheDocument()
    for (const name of ['Q1', 'Half', 'Q3', 'Final']) expect(moment(name)).toHaveAttribute('aria-pressed', 'true')
    expect(moment('Final')).toBeDisabled()
    expect(screen.getByText('The final score always counts.')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Also every time the score changes' })).not.toBeChecked()
    await user.click(moment('Q1'))
    await user.click(moment('Q1'))
    await createPoolFromHere('Test Pool')
    await waitFor(() => expect(mockPush).toHaveBeenCalled())
    const insert = fake.calls.find(c => c.startsWith('sq_pools:insert'))
    expect(insert).toContain('"scoring_mode":"quarter"')
    expect(insert).toContain('"win_moments":["q1","halftime","q3","final"]')
  })

  it.each([
    ['just the final', ['Q1', 'Half', 'Q3'], false, 'quarter', '["final"]', false],
    ['half and final', ['Q1', 'Q3'], false, 'quarter', '["halftime","final"]', true],
    ['every score and the final', ['Q3', 'Half', 'Q1'], true, 'score_change', '["final"]', false],
    ['every score, half and final', ['Q1', 'Q3'], true, 'hybrid', '["halftime","final"]', true],
  ])('one game: %s', async (_, off, every, mode, moments, halftime) => {
    const user = await oneGame()
    for (const name of off) await user.click(moment(name))
    if (every) await user.click(screen.getByRole('checkbox', { name: 'Also every time the score changes' }))
    await createPoolFromHere('Test Pool')
    await waitFor(() => expect(mockPush).toHaveBeenCalled())
    const insert = fake.calls.find(c => c.startsWith('sq_pools:insert'))
    expect(insert).toContain(`"scoring_mode":"${mode}"`)
    expect(insert).toContain(`"win_moments":${moments}`)
    expect(fake.calls.find(c => c.startsWith('sq_games:insert'))).toContain(`"pays_halftime":${halftime}`)
  })

  it('a pool of many games saves no moments: each game has its own rule', async () => {
    fake = makeFakeSpy()
    await createPool('squares')
    await waitFor(() => expect(mockPush).toHaveBeenCalled())
    expect(fake.calls.find(c => c.startsWith('sq_pools:insert'))).not.toContain('win_moments')
  })

  it('asks no season label and no reverse scoring, and a squares pool still counts reverse winners', async () => {
    await openAt('squares')
    expect(screen.getByText(/which games/i)).toBeInTheDocument()
    expect(screen.queryByText(/season/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/reverse/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/slug/i)).not.toBeInTheDocument()

    await createPoolFromHere('Test Pool')
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/pools/pool-1'))
    expect(fake.calls[0]).not.toContain('season_label')
    expect(fake.calls.find(c => c.startsWith('sq_pools:insert'))).toContain('"reverse_scoring":true')
  })

  it('asks the grid size for every kind of squares pool, 10×10 unless changed', async () => {
    const user = await openAt('squares')
    const size = (name: RegExp) => screen.getByRole('button', { name })
    for (const kind of [/^nfl playoffs/i, /^march madness/i, /^one game/i, /^college football/i]) {
      await user.click(size(kind))
      expect(size(/^10×10/)).toHaveAttribute('aria-pressed', 'true')
      expect(size(/^5×5/)).toHaveAttribute('aria-pressed', 'false')
    }
    await createPoolFromHere('Test Pool')
    await waitFor(() => expect(mockPush).toHaveBeenCalled())
    expect(fake.calls.find(c => c.startsWith('sq_pools:insert'))).toContain('"grid_size":10')
  })

  it('makes a 5×5 pool, of the kind chosen before or after the size', async () => {
    const user = await openAt('squares')
    await user.click(screen.getByRole('button', { name: /^5×5/ }))
    await user.click(screen.getByRole('button', { name: /^one game/i }))
    expect(screen.getByRole('button', { name: /^5×5/ })).toHaveAttribute('aria-pressed', 'true')
    await createPoolFromHere('Test Pool')
    await waitFor(() => expect(mockPush).toHaveBeenCalled())
    const insert = fake.calls.find(c => c.startsWith('sq_pools:insert'))
    expect(insert).toContain('"grid_size":5')
    expect(insert).toContain('"event_type":"single_game"')
  })

  it('shows the link as the whole address, filled in from the name', async () => {
    const user = await openAt('bowl_buster')
    await user.type(screen.getByLabelText(/pool name/i), 'Test Pool')
    expect(screen.getByText(`${window.location.host}/bowls/test-pool`)).toBeInTheDocument()
    expect(screen.getByText(/players fill out their picks/i)).toBeInTheDocument()
  })

  it('keeps a link the commissioner changed when they then change the name', async () => {
    fake = makeFakeSupabase({ 'pools:insert': POOL_ROW })
    const user = await openAt('bowl_buster')
    await user.type(screen.getByLabelText(/pool name/i), 'Test Pool')
    await user.click(screen.getByRole('button', { name: /^change/i }))
    const link = screen.getByLabelText(/link for players/i)
    await user.clear(link)
    await user.type(link, 'office-bowls')
    await user.type(screen.getByLabelText(/pool name/i), ' Again')

    expect(link).toHaveValue('office-bowls')
    await submit(user)
    await waitFor(() => expect(mockPush).toHaveBeenCalled())
    expect(fake.calls.find(c => c.startsWith('bowl_pools:insert'))).toContain('"public_slug":"office-bowls"')
  })

  it('says to add a link when the name gives none, for a pool that needs one, and makes nothing', async () => {
    const user = await openAt('bowl_buster')
    await user.type(screen.getByLabelText(/pool name/i), '!!!')
    expect(screen.getByLabelText(/link for players/i)).toHaveValue('')
    await submit(user)

    expect(await screen.findByText(/add a link for players/i)).toBeInTheDocument()
    expect(fake.calls).toEqual([])
  })

  it('makes a squares pool with no link when the name gives none, as before', async () => {
    await createPool('squares', { name: '!!!' })
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/pools/pool-1'))
    expect(fake.calls.find(c => c.startsWith('sq_pools:insert'))).toContain('"public_slug":null')
  })

  it('follows the new kind of pool after Back', async () => {
    const user = await openAt('squares')
    await user.click(screen.getByRole('button', { name: /^one game/i }))
    await user.click(screen.getByRole('button', { name: /back/i }))
    await user.click(screen.getByRole('button', { name: CARD.nfl_desperation }))
    await user.type(screen.getByLabelText(/pool name/i), 'Test Pool')

    expect(screen.getByText(`${window.location.host}/desperation/test-pool`)).toBeInTheDocument()
    expect(screen.queryByText(/which games/i)).not.toBeInTheDocument()
  })

  it('starts again at the cards, empty, when closed and opened again', async () => {
    const user = await openAt('bowl_buster')
    await user.type(screen.getByLabelText(/pool name/i), 'Half Done')
    await user.click(screen.getByRole('button', { name: /^cancel$/i }))
    await user.click(screen.getByRole('button', { name: /^create pool$/i }))

    expect(await screen.findByText('What kind of pool?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: CARD.bowl_buster }))
    expect(screen.getByLabelText(/pool name/i)).toHaveValue('')
  })
})

async function createPoolFromHere(name: string) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText(/pool name/i), name)
  await submit(user)
}

function makeFakeSpy() {
  return makeFakeSupabase({
    'pools:insert': POOL_ROW,
    'sq_pools:insert': { data: { id: 'sq-1' }, error: null },
    'sq_games:insert': { data: null, error: null },
  })
}
