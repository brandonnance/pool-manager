import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { NdEntriesCard } from '../nd-entries-card'
import { NdMyEntryCard } from '../nd-my-entry-card'
import type { NdDashboardEntry } from '@/lib/data/desperation'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

const entry = (id: string, url: string | null): NdDashboardEntry => ({
  id, email: `${id}@example.com`, display_name: id, url, active: true, joined_week: 1,
  invite_sent_at: null, last_seen_at: null, created_at: '2026-09-01T00:00:00Z',
})
const MINE = entry('derek', 'https://example.com/desperation/d/e/mine')
const THEIRS = entry('ann', null)
const row = (name: string) => screen.getAllByText(name)[0].closest('li')!

describe('NdEntriesCard', () => {
  it('offers to copy a link only for a player whose link the viewer was given, and to resend for everyone', () => {
    render(<NdEntriesCard ndPoolId="nd1" publicSlug="d" entries={[MINE, THEIRS]} seasonTotals={{}} />)

    expect(within(row('derek')).getByRole('button', { name: 'Copy link' })).toBeInTheDocument()
    expect(within(row('ann')).queryByRole('button', { name: 'Copy link' })).not.toBeInTheDocument()
    expect(within(row('ann')).getByRole('button', { name: 'Resend invite' })).toBeInTheDocument()
  })

  it('says how a player gets their link again when the viewer cannot copy it', () => {
    const { rerender } = render(<NdEntriesCard ndPoolId="nd1" publicSlug="d" entries={[MINE, THEIRS]} seasonTotals={{}} />)
    expect(screen.getByText(/links go only to the player/i)).toBeInTheDocument()

    rerender(<NdEntriesCard ndPoolId="nd1" publicSlug="d" entries={[MINE]} seasonTotals={{}} />)
    expect(screen.queryByText(/links go only to the player/i)).not.toBeInTheDocument()
  })

  it('a link to one person shows only them, and an id that is gone shows everyone', () => {
    const { unmount } = render(<NdEntriesCard ndPoolId="nd1" publicSlug="d" entries={[MINE, THEIRS]} seasonTotals={{}} show={{ person: 'ann' }} />)
    expect(screen.getByPlaceholderText('Filter…')).toHaveValue('ann@example.com')
    expect(screen.queryByText('derek')).not.toBeInTheDocument()
    expect(row('ann')).toBeInTheDocument()
    unmount()
    render(<NdEntriesCard ndPoolId="nd1" publicSlug="d" entries={[MINE, THEIRS]} seasonTotals={{}} show={{ person: 'gone' }} />)
    expect(row('derek')).toBeInTheDocument()
    expect(row('ann')).toBeInTheDocument()
  })
})

describe('NdMyEntryCard', () => {
  it('opens the commissioner\'s own picks', () => {
    render(<NdMyEntryCard ndPoolId="nd1" mine={MINE} viewerEmail="derek@example.com" seasonPoints={4} />)
    expect(screen.getByRole('link', { name: /open my picks/i })).toHaveAttribute('href', MINE.url)
  })
})
