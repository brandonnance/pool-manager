import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/components/orgs/create-org-button', () => ({ CreateOrgButton: () => <button>Create organization</button> }))
import { NoOrganization } from '../no-organization'

describe('NoOrganization', () => {
  it('gives a player their links in one press, without asking anyone', () => {
    const { container } = render(<NoOrganization email="pat@example.com" pools={[{ id: 'p1', name: 'Bowl Buster 2026', href: '/bowls/b' }]} />)
    expect(screen.getByRole('button', { name: 'Email me my links' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(container.textContent).not.toMatch(/ask your commissioner/i)
  })

  it('asks for the address they entered with when this one is in no pool', () => {
    render(<NoOrganization email="pat@example.com" pools={[]} />)
    expect(screen.getByLabelText('Your email')).toBeInTheDocument()
    expect(screen.getByText(/another email/i)).toBeInTheDocument()
  })
})
