import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { pool25, rows2025 } from '@/lib/bowl/__tests__/helpers'
import { BowlGamesCard } from '../bowl-games-card'
import { BowlEntrantsCard } from '../bowl-entrants-card'
import { BowlSettingsCard } from '../bowl-settings-card'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const LOCKED_REASON = 'The pool is locked. Void the game instead.'

describe('BowlGamesCard: the Include boxes', () => {
  const boxes = () => screen.getAllByRole('checkbox')
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-08T12:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })

  it('are live, with no reason shown, while entries are closed and there are none', () => {
    render(<BowlGamesCard bowlPool={{ ...pool25, entries_open: false }} games={rows2025} entryCount={0} />)
    expect(boxes().length).toBeGreaterThan(0)
    for (const b of boxes()) expect(b).toBeEnabled()
    expect(screen.queryByText(LOCKED_REASON)).not.toBeInTheDocument()
  })

  it('stay live with entries in and entries open: a drop is allowed', () => {
    render(<BowlGamesCard bowlPool={{ ...pool25, entries_open: true }} games={rows2025} entryCount={116} />)
    for (const b of boxes()) expect(b).toBeEnabled()
    expect(screen.queryByText(LOCKED_REASON)).not.toBeInTheDocument()
  })

  it('are disabled after the lock, with the reason shown like the lock reason is today', () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    render(<BowlGamesCard bowlPool={pool25} games={rows2025} entryCount={2} />)
    for (const b of boxes()) expect(b).toBeDisabled()
    expect(screen.getByText(LOCKED_REASON)).toHaveClass('text-ink-muted')
    expect(boxes()[0].closest('label')).toHaveAttribute('title', LOCKED_REASON)
  })

  it('disable only the dropped bowl that cannot be added, with its reason in the title', () => {
    const bowl = rows2025.find(r => r.round === 'bowl')!
    const tbd = { ...bowl, included: false, away_team: null, kickoff_at: '2026-12-20T17:00:00Z' }
    const games = rows2025.map(r => (r.id === bowl.id ? tbd : r))
    render(<BowlGamesCard bowlPool={{ ...pool25, entries_open: true }} games={games} entryCount={3} />)
    const box = screen.getAllByRole('checkbox', { name: `Include ${bowl.name}` })[0]
    expect(box).toBeDisabled()
    expect(box.closest('label')).toHaveAttribute('title', "That game doesn't have both teams yet.")
    expect(boxes().filter(b => b.hasAttribute('disabled') || b.getAttribute('aria-disabled') === 'true').length).toBeLessThan(boxes().length)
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
