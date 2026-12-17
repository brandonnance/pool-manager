import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PoolStatusTag } from '../pool-status-tag'

describe('PoolStatusTag', () => {
  it('says the shared word for the step, each with its own look', () => {
    const { rerender } = render(<PoolStatusTag step="accepting" />)
    expect(screen.getByText('Accepting entries')).toHaveClass('border-ledger/40', 'bg-ledger-tint', 'text-ledger')
    rerender(<PoolStatusTag step="setup" />)
    expect(screen.getByText('Setting up')).toHaveClass('border-dashed')
    rerender(<PoolStatusTag step="playing" />)
    expect(screen.getByText('In progress')).toHaveClass('border-ink')
    rerender(<PoolStatusTag step="finished" />)
    expect(screen.getByText('Finished')).toHaveClass('bg-paper-shade')
  })
})
