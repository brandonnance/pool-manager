import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

let user: { id: string } | null = null
const redirect = vi.fn((to: string) => { throw new Error(`redirect ${to}`) })
vi.mock('next/navigation', () => ({ redirect: (to: string) => redirect(to) }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) }))

import Home from '../page'

beforeEach(() => { user = null; redirect.mockClear() })

describe('the front page', () => {
  it('sends someone signed in to their dashboard', async () => {
    user = { id: 'u1' }
    await expect(Home()).rejects.toThrow('redirect /dashboard')
  })

  it('tells a player they need no account, before it offers one', async () => {
    const { container } = render(await Home())
    expect(redirect).not.toHaveBeenCalled()
    const text = container.textContent!
    expect(text.indexOf('You don’t need an account')).toBeGreaterThan(-1)
    expect(text.indexOf('You don’t need an account')).toBeLessThan(text.indexOf('Create an account'))
    expect(screen.getByRole('button', { name: 'Email me my links' })).toBeInTheDocument()
    expect(text).toMatch(/link from whoever runs your pool/i)
  })

  it('keeps sign in one tap away', async () => {
    render(await Home())
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/signup')
  })
})
