import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GenerateLinkButton } from '../generate-link-button'

const insert = vi.hoisted(() => vi.fn(async (row: Record<string, unknown>) => ({ error: row ? null : null })))
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'me' } } }) }, from: () => ({ insert }) }),
}))

describe('GenerateLinkButton', () => {
  it('saves the expiry that was picked, and Never when none was', async () => {
    render(<GenerateLinkButton poolId="p1" />)
    await userEvent.click(screen.getByRole('button', { name: 'Generate Invite Link' }))
    const expires = screen.getByRole('combobox', { name: 'Expires' })
    expect(expires).toHaveTextContent('Never')
    await userEvent.click(expires)
    await userEvent.click(await screen.findByRole('option', { name: 'In 7 days' }))
    expect(screen.getByRole('combobox', { name: 'Expires' })).toHaveTextContent('In 7 days')
    await userEvent.click(screen.getByRole('button', { name: 'Generate' }))
    await waitFor(() => expect(insert).toHaveBeenCalledTimes(1))
    const days = (Date.parse(insert.mock.calls[0][0].expires_at as string) - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(6.99)
    expect(days).toBeLessThanOrEqual(7)
  })
})
