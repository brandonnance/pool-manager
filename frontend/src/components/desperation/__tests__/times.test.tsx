import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { inviteEmail } from '@/lib/desperation/emails'
import type { NdGame, NdWeek } from '@/lib/desperation/types'
import { LockCountdown } from '../lock-countdown'
import { PicksPanel } from '../picks-panel'

// Week 16 of 2026: Thursday night, then noon Sunday in Chicago, which is when the week locks.
const LOCK = '2026-12-27T18:00:00Z'
const week = { season_year: 2026, week_number: 16, lock_at: LOCK, status: 'open' } as NdWeek
const game = {
  id: 'g', home_abbr: 'CHI', home_team: 'Bears', away_abbr: 'GB', away_team: 'Packers', status: 'scheduled', kickoff_at: '2026-12-25T01:15:00Z',
} as NdGame

describe('times a player reads', () => {
  // Before the lock, whatever day the tests run on
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-24T00:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })

  it('the picks page: kickoff and lock in the viewer\'s own time', () => {
    render(<PicksPanel week={week} games={[game]} picks={{}} saving={new Set()} now={Date.parse('2026-12-24T00:00:00Z')} onPick={() => {}} />)
    expect(screen.getByRole('heading', { name: 'Thu, Dec 24 at 7:15 PM CT' })).toBeInTheDocument()
    expect(screen.getByText('Thu 7:15 PM CT')).toBeInTheDocument()
    expect(screen.getByText(/everything locks/)).toHaveTextContent('everything locks Sunday at 12:00 PM CT.')
  })

  it('the countdown names the week lock the same way', () => {
    render(<LockCountdown week={week} games={[{ ...game, kickoff_at: LOCK, lock_at: null } as never]} />)
    expect(screen.getByText(/Sun 12:00 PM CT/)).toBeInTheDocument()
  })

  it('an email says Eastern', () => {
    const { html } = inviteEmail({ poolName: 'P', url: 'https://x.test/e/1', firstKickoffAt: game.kickoff_at, lockAt: LOCK })
    expect(html).toContain('Thu, Dec 24 at 8:15 PM ET')
    expect(html).toContain('Sun, Dec 27 at 1:00 PM ET')
  })
})
