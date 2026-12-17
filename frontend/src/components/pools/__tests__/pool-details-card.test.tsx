import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PoolDetailsCard } from '../pool-details-card'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

const pool = { id: 'p1', name: 'Bowl Buster 2026' }

describe('PoolDetailsCard', () => {
  it('a commissioner can rename the pool and sees which organization it is in, but cannot move it', () => {
    render(<PoolDetailsCard pool={pool} orgName="Drewsbracket" canMove={false} />)
    expect(screen.getByRole('button', { name: 'Rename Bowl Buster 2026' })).toBeInTheDocument()
    expect(screen.getByText('Drewsbracket')).toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })
  it('the super admin can move it too', () => {
    render(<PoolDetailsCard pool={pool} orgName="Drewsbracket" canMove />)
    expect(screen.getByRole('button', { name: 'Move Bowl Buster 2026 to another organization' })).toBeInTheDocument()
  })
  it('leaves the organization out for someone who cannot see it', () => {
    render(<PoolDetailsCard pool={pool} orgName={null} canMove={false} />)
    expect(screen.queryByText('Organization')).toBeNull()
  })
})
