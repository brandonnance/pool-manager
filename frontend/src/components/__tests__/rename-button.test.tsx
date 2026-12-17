import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RenameButton } from '../rename-button'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const writes: unknown[] = []
let answer: { data: unknown[] | null; error: { message: string } | null }
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: (table: string) => ({
      update: (row: unknown) => ({ eq: (_: string, id: string) => ({ select: async () => { writes.push({ table, row, id }); return answer } }) }),
    }),
  }),
}))

const open = async (what: 'pool' | 'organization' = 'pool') => {
  render(<RenameButton what={what} id="p1" name="Bowl Buster 2026" />)
  await userEvent.click(screen.getByRole('button', { name: 'Rename Bowl Buster 2026' }))
  return screen.getByRole('textbox', { name: 'Name' })
}
const save = () => screen.getByRole('button', { name: 'Save' })

beforeEach(() => { writes.length = 0; answer = { data: [{ id: 'p1' }], error: null }; vi.clearAllMocks() })

describe('RenameButton', () => {
  it('starts from the name it has, and saves a new one cleaned up', async () => {
    const box = await open()
    expect(box).toHaveValue('Bowl Buster 2026')
    expect(save()).toBeDisabled()
    await userEvent.clear(box)
    await userEvent.type(box, '  Bowl   Buster 2027 {Enter}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(writes).toEqual([{ table: 'pools', row: { name: 'Bowl Buster 2027' }, id: 'p1' }])
    expect(refresh).toHaveBeenCalled()
  })

  it('says a pool keeps its share link', async () => {
    await open()
    expect(screen.getByText(/share link stays the same/)).toBeInTheDocument()
  })

  it('renames an organization the same way', async () => {
    await userEvent.type(await open('organization'), '!')
    expect(screen.queryByText(/share link/)).toBeNull()
    await userEvent.click(save())
    expect(writes).toEqual([{ table: 'organizations', row: { name: 'Bowl Buster 2026!' }, id: 'p1' }])
  })

  it('cannot save an empty name', async () => {
    await userEvent.clear(await open())
    expect(save()).toBeDisabled()
    expect(screen.getByText('Type a name.')).toBeInTheDocument()
  })

  it('a refusal changes nothing, says so, and keeps what was typed', async () => {
    answer = { data: [], error: null }
    await userEvent.type(await open(), '!')
    await userEvent.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was changed')
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Bowl Buster 2026!')
    expect(refresh).not.toHaveBeenCalled()
  })
})
