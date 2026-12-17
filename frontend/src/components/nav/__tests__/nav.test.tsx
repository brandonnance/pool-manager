import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MainNav } from '../main-nav'
import { MobileNav } from '../mobile-nav'

let path = '/dashboard'
vi.mock('next/navigation', () => ({ usePathname: () => path }))
const links = () => screen.getAllByRole('link').map((l) => l.textContent).filter(Boolean)

describe('the main navigation', () => {
  it('the super admin has Home, which covers organizations too', () => {
    path = '/orgs/o1'
    render(<MainNav isSuperAdmin />)
    expect(links()).toEqual(['Home'])
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  })
  it('everyone else keeps Dashboard and Organizations', () => {
    path = '/orgs'
    render(<MainNav isSuperAdmin={false} />)
    expect(links()).toEqual(['Dashboard', 'Organizations'])
    expect(screen.getByRole('link', { name: 'Organizations' })).toHaveAttribute('aria-current', 'page')
  })
  it('the phone menu has the same links', async () => {
    const { unmount } = render(<MobileNav isSuperAdmin />)
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(links()).toEqual(['Home', 'Users', 'Site Settings'])
    unmount()
    render(<MobileNav isSuperAdmin={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(links()).toEqual(['Dashboard', 'Organizations'])
  })
})
