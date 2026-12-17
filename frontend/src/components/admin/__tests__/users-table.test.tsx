import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { UsersTable } from '../users-table'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

const person = (id: string, display_name: string, email: string, deactivated_at: string | null = null) => ({
  id, display_name, email, deactivated_at, is_super_admin: false, created_at: '2026-12-10T20:15:54Z',
})
const USERS = [person('u1', 'Ducker', 'quack@example.com'), person('u2', 'Amanda', 'amanda@example.com')]
const show = (users = USERS) => render(<UsersTable users={users} orgCountMap={{}} currentUserId="me" />)
const names = () => within(screen.getByRole('table')).queryAllByText(/^(Ducker|Amanda)$/).map((n) => n.textContent)

const fetchMock = vi.fn()
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => { vi.unstubAllGlobals() })

describe('UsersTable', () => {
  it('finds a person by their email as well as their name', async () => {
    const user = userEvent.setup()
    show()
    const box = screen.getByPlaceholderText('Search by name or email')
    await user.type(box, 'QUACK@')
    expect(names()).toEqual(['Ducker'])
    await user.clear(box)
    await user.type(box, 'aman')
    expect(names()).toEqual(['Amanda'])
  })

  it('deactivates through the server, then shows the new state', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) })
    show([USERS[0]])
    await user.click(within(screen.getByRole('table')).getByRole('button', { name: 'Deactivate' }))
    await user.click(screen.getByRole('button', { name: 'Deactivate user' }))

    await waitFor(() => expect(refresh).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/admin/users')
    expect(JSON.parse(init.body)).toEqual({ userId: 'u1', action: 'deactivate' })
  })

  it('shows the reason in the dialog when it did not work', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Their sign-in could not be changed. Try again.' }) })
    show([person('u3', 'BG', 'bg@example.com', '2026-09-06T22:41:02Z')])
    await user.click(within(screen.getByRole('table')).getByRole('button', { name: 'Reactivate' }))
    await user.click(screen.getByRole('button', { name: 'Reactivate user' }))

    expect(await screen.findByText('Their sign-in could not be changed. Try again.')).toBeInTheDocument()
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ userId: 'u3', action: 'reactivate' })
    expect(refresh).not.toHaveBeenCalled()
  })
})
