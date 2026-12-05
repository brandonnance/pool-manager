import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { pool25, rows2025 } from '@/lib/bowl/__tests__/helpers'
import { BowlGamesCard } from '../bowl-games-card'

const OPEN_REASON = 'Close entries first to change which games count.'
const ENTRIES_REASON = "Games can't be added or dropped once entries are in."

describe('BowlGamesCard: the Include boxes', () => {
  const boxes = () => screen.getAllByRole('checkbox')

  it('are live, with no reason shown, while entries are closed and there are none', () => {
    render(<BowlGamesCard bowlPool={{ ...pool25, entries_open: false }} games={rows2025} entryCount={0} />)
    expect(boxes().length).toBeGreaterThan(0)
    for (const b of boxes()) expect(b).toBeEnabled()
    expect(screen.queryByText(OPEN_REASON)).not.toBeInTheDocument()
    expect(screen.queryByText(ENTRIES_REASON)).not.toBeInTheDocument()
  })

  it('are disabled, with the reason shown like the entries-in reason, while entries are open', () => {
    render(<BowlGamesCard bowlPool={{ ...pool25, entries_open: true }} games={rows2025} entryCount={0} />)
    for (const b of boxes()) expect(b).toBeDisabled()
    expect(screen.getByText(OPEN_REASON)).toHaveClass('text-ink-muted')
    expect(boxes()[0].closest('label')).toHaveAttribute('title', OPEN_REASON)
  })

  it('still give the entries-in reason once entries exist', () => {
    render(<BowlGamesCard bowlPool={{ ...pool25, entries_open: true }} games={rows2025} entryCount={2} />)
    for (const b of boxes()) expect(b).toBeDisabled()
    expect(screen.getByText(ENTRIES_REASON)).toHaveClass('text-ink-muted')
    expect(screen.queryByText(OPEN_REASON)).not.toBeInTheDocument()
  })
})
