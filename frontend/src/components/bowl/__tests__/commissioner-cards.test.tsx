import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { pool25, rows2025 } from '@/lib/bowl/__tests__/helpers'
import { BowlGamesCard } from '../bowl-games-card'
import { BowlEntrantsCard } from '../bowl-entrants-card'
import { BowlSettingsCard } from '../bowl-settings-card'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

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

describe('BowlEntrantsCard: why an email was not sent', () => {
  const entrant = {
    id: 'en-1', name: 'Pat', email: 'pat@example.com', active: true, entryCount: 1,
    confirmation_sent_at: null, confirmation_error: 'Mailbox unavailable', created_at: '2026-12-06T10:00:00.000Z',
  }

  it('a tap opens the reason and leaves it open (a phone sends a mouse-enter just before the click)', () => {
    render(<BowlEntrantsCard bowlPoolId="bp-1" entryCount={1} entrants={[entrant]} />)
    const trigger = screen.getAllByRole('button', { name: 'Email not sent. Show why' })[0]
    fireEvent.mouseEnter(trigger)
    expect(screen.queryByText('Mailbox unavailable')).not.toBeInTheDocument()
    fireEvent.click(trigger)
    expect(screen.getByText('Mailbox unavailable')).toBeInTheDocument()
    fireEvent.mouseLeave(trigger)
    expect(screen.getByText('Mailbox unavailable')).toBeInTheDocument()
    fireEvent.click(trigger)
    expect(screen.queryByText('Mailbox unavailable')).not.toBeInTheDocument()
  })
})

describe('BowlSettingsCard: the edit switch', () => {
  it('says what the switch does and what off means, with no promise of a later date', () => {
    render(<BowlSettingsCard bowlPool={pool25} games={rows2025} poolStatus="open" entryCount={0} />)
    expect(screen.getByText('Let people change their picks until the lock')).toBeInTheDocument()
    expect(
      screen.getByText('Off: an entry is final once submitted. A game whose teams change can always be re-picked.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Wednesday/)).not.toBeInTheDocument()
  })
})
