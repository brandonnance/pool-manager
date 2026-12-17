import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MovePoolButton } from '../move-pool-button'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const MOVE = {
  from: { id: 'drews', name: 'Drewsbracket' },
  targets: [
    { id: 'curlee', name: 'Curlee Org', starts: ['Derek'], stops: [{ userId: 'drew', name: 'Drew' }, { userId: 'ruth', name: 'Ruth' }] },
    { id: 'test', name: 'TestOrg', starts: [], stops: [] },
  ],
}
let look: () => Response
let answer: () => Response
const sent: unknown[] = []
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  vi.clearAllMocks()
  sent.length = 0
  look = () => json(MOVE)
  answer = () => json({ success: true })
  vi.stubGlobal('fetch', vi.fn(async (_: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return look()
    sent.push(JSON.parse(init.body as string))
    return answer()
  }))
})

const open = async () => {
  render(<MovePoolButton poolId="p1" poolName="Bowl Buster 2026" />)
  await userEvent.click(screen.getByRole('button', { name: 'Move Bowl Buster 2026 to another organization' }))
}
const pick = async (name: string) => {
  await userEvent.click(await screen.findByRole('combobox', { name: 'Move it to' }))
  await userEvent.click(await screen.findByRole('option', { name }))
}
const go = () => screen.getByRole('button', { name: 'Move it' })

describe('MovePoolButton', () => {
  it('asks for nothing until it is opened, and cannot move before an organization is picked', async () => {
    render(<MovePoolButton poolId="p1" poolName="Bowl Buster 2026" />)
    expect(fetch).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button'))
    expect(await screen.findByText(/It is in Drewsbracket now/)).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/admin/move-pool?poolId=p1', expect.anything())
    expect(go()).toBeDisabled()
  })

  it('says who starts running it, and keeps whoever would stop unless unticked', async () => {
    await open()
    await pick('Curlee Org')
    expect(screen.getByText(/Derek will run this pool too/)).toBeInTheDocument()
    const drew = screen.getByRole('checkbox', { name: 'Keep Drew as a commissioner' })
    expect(drew).toBeChecked()
    await userEvent.click(drew)
    expect(screen.getByText('Drew will no longer run this pool.')).toBeInTheDocument()
    await userEvent.click(go())
    await waitFor(() => expect(sent).toEqual([{ poolId: 'p1', fromOrgId: 'drews', toOrgId: 'curlee', keep: ['ruth'] }]))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(toast.success).toHaveBeenCalledWith('Bowl Buster 2026 is in Curlee Org now')
    expect(refresh).toHaveBeenCalled()
  })

  it('says so when nobody starts or stops', async () => {
    await open()
    await pick('TestOrg')
    expect(screen.getByText('The same people run it.')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('a refusal stays on screen, and the pool page is read again', async () => {
    answer = () => json({ error: 'This pool is in another organization now.' }, 409)
    await open()
    await pick('TestOrg')
    await userEvent.click(go())
    expect(await screen.findByRole('alert')).toHaveTextContent('This pool is in another organization now.')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('says when there is nowhere to move it, and when the list could not be read', async () => {
    look = () => json({ ...MOVE, targets: [] })
    await open()
    expect(await screen.findByText(/no other organization/)).toBeInTheDocument()
  })

  it('a list that could not be read is an error, not an empty list', async () => {
    look = () => json({ error: 'The organizations could not be read just now. Try again.' }, 500)
    await open()
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be read')
    expect(screen.queryByText(/no other organization/)).toBeNull()
  })
})
