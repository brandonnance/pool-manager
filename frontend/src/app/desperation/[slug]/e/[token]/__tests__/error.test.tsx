import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import PlayerPageError from '../error'

describe('player page error', () => {
  it('says the saved picks are safe, offers another try and never shows the technical error', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<PlayerPageError error={new Error('nd_picks read failed')} />)
    expect(screen.getByRole('heading', { name: "We couldn't load your picks" })).toBeInTheDocument()
    expect(screen.getByText(/anything you already saved is safe/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.queryByText(/nd_picks/)).not.toBeInTheDocument()
  })
})
