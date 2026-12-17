import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PoolTypesSettings } from '../pool-types-settings'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

/** What the save sent, and what the database answers. */
let saved: unknown
let answer: { data: Array<{ key: string }> | null; error: { message: string } | null }
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: () => ({
      update: (values: { value: unknown }) => {
        saved = values.value
        return { eq: () => ({ select: async () => answer }) }
      },
    }),
  }),
}))

const STORED = { squares: true, golf: false, march_madness: false, nfl_desperation: true, bowl_buster: true }

beforeEach(() => {
  vi.clearAllMocks()
  saved = undefined
  answer = { data: [{ key: 'enabled_pool_types' }], error: null }
})

describe('PoolTypesSettings', () => {
  it('has a switch for every pool type, each showing whether it is on', () => {
    render(<PoolTypesSettings initialPoolTypes={STORED} />)
    const on = Object.fromEntries(
      screen.getAllByRole('switch').map((s) => [s.getAttribute('aria-label') ?? (s as HTMLElement).id, s.getAttribute('aria-checked')])
    )
    expect(on).toEqual({ squares: 'true', golf: 'false', march_madness: 'false', nfl_desperation: 'true', bowl_buster: 'true' })
    expect(screen.getByLabelText('Bowl Buster')).toBeInTheDocument()
    expect(screen.getByLabelText('NFL Desperation')).toBeInTheDocument()
  })

  it('turns Bowl Buster off and leaves the other four as they were', async () => {
    const user = userEvent.setup()
    render(<PoolTypesSettings initialPoolTypes={STORED} />)
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()

    await user.click(screen.getByLabelText('Bowl Buster'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(saved).toEqual({ ...STORED, bowl_buster: false }))
    expect(toast.success).toHaveBeenCalled()
    expect(refresh).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  })

  it('offers no save once a switch is put back', async () => {
    const user = userEvent.setup()
    render(<PoolTypesSettings initialPoolTypes={STORED} />)
    await user.click(screen.getByLabelText('NFL Desperation'))
    await user.click(screen.getByLabelText('NFL Desperation'))
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  })

  it('says so when the database changed nothing, and keeps the save button', async () => {
    const user = userEvent.setup()
    answer = { data: [], error: null }
    render(<PoolTypesSettings initialPoolTypes={STORED} />)
    await user.click(screen.getByLabelText('Squares'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(toast.success).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()
  })
})
