import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PoolStatusTag } from '../pool-status-tag'

describe('PoolStatusTag', () => {
  it('renders each generic status as before when no label is given', () => {
    const { rerender } = render(<PoolStatusTag status="open" />)
    expect(screen.getByText('Accepting entries')).toHaveClass('border-ledger/40', 'bg-ledger-tint', 'text-ledger')
    rerender(<PoolStatusTag status="draft" />)
    expect(screen.getByText('Draft')).toHaveClass('border-dashed')
    rerender(<PoolStatusTag status="mystery" />)
    expect(screen.getByText('mystery')).toBeInTheDocument()
  })

  it('a label replaces the words; the look still follows the status', () => {
    render(<PoolStatusTag status="draft" label="Not open yet" />)
    const tag = screen.getByText('Not open yet')
    expect(tag).toHaveClass('border-dashed', 'text-ink-muted')
    expect(screen.queryByText('Draft')).not.toBeInTheDocument()
  })
})
