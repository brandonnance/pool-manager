import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const params = new URLSearchParams()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => params }))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: {} }) }))

import { LoginForm } from '../login-form'
import { SignupForm } from '../signup-form'

beforeEach(() => params.delete('next'))

describe('someone who only came to play', () => {
  it('finds the links box above the sign-up form', () => {
    const { container } = render(<SignupForm />)
    expect(screen.getByRole('button', { name: 'Email me my links' })).toBeInTheDocument()
    const text = container.textContent!
    expect(text.indexOf('You don’t need an account')).toBeLessThan(text.indexOf('Display Name'))
  })

  it('finds the way back to it on the sign-in form', () => {
    render(<LoginForm />)
    expect(screen.getByRole('link', { name: 'Email me my links' })).toHaveAttribute('href', '/')
  })

  it('is not told so when an invite link sent them: that one does need an account', () => {
    params.set('next', '/join/abc')
    const signup = render(<SignupForm />)
    expect(signup.container.textContent).not.toContain('You don’t need an account')
    signup.unmount()
    const login = render(<LoginForm />)
    expect(login.container.textContent).not.toContain('You don’t need an account')
  })
})
