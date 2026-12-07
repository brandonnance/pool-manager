import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { pool } from '@/lib/bowl/__tests__/helpers'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => ({})) }))
vi.mock('@/lib/bowl/server', async importActual => ({ ...(await importActual<typeof import('@/lib/bowl/server')>()), getSheet: vi.fn(), getPublicPool: vi.fn(), isBowlPoolOver: vi.fn(async () => false) }))
vi.mock('@/lib/bowl/board', () => ({ loadBoard: vi.fn() }))
vi.mock('@/lib/bowl/background-sync', () => ({ refreshBowlPoolInBackground: vi.fn() }))
vi.mock('@/components/bowl/board/bowl-board', () => ({ BowlBoard: () => <p>The leaderboard</p> }))

import { getPublicPool, getSheet, isBowlPoolOver } from '@/lib/bowl/server'
import { loadBoard, type Board } from '@/lib/bowl/board'
import BowlBusterPage, { generateMetadata, maxDuration } from '../page'
import { maxDuration as entrantMaxDuration } from '../e/[token]/page'

const SLUG = 'office-pool'
const sheet = vi.mocked(getSheet)
const load = vi.mocked(loadBoard)
const locked = {
  state: 'locked' as const,
  bowlPool: pool({ public_slug: SLUG, season_year: 2026, lock_at: '2026-12-12T17:00:00.000Z' }),
  poolName: 'Office Pool',
  entryCount: 3,
  sheet: null,
  poolStatus: 'open',
}
const renderPage = async () => render(await BowlBusterPage({ params: Promise.resolve({ slug: SLUG }) }))

let errSpy: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  sheet.mockReset()
  load.mockReset()
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => errSpy.mockRestore())

describe('the public Bowl Buster page and search engines', () => {
  const found = (lockAt: string) => ({
    bowlPool: pool({ public_slug: SLUG, season_year: 2026, lock_at: lockAt }),
    pool: { id: 'pp', name: 'Office Pool', status: 'open' },
  })
  const meta = () => generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

  it('asks search engines to leave the leaderboard out once picks are locked', async () => {
    vi.mocked(getPublicPool).mockResolvedValue(found('2020-01-01T00:00:00.000Z') as never)
    expect((await meta()).robots).toEqual({ index: false, follow: false })
  })

  it('describes a finished pool as "Final standings are up." and stays noindex', async () => {
    vi.mocked(getPublicPool).mockResolvedValue(found('2020-01-01T00:00:00.000Z') as never)
    vi.mocked(isBowlPoolOver).mockResolvedValueOnce(true)
    const m = await meta()
    expect(m.description).toBe('Final standings are up.')
    expect(m.robots).toEqual({ index: false, follow: false })
  })

  it('keeps "The leaderboard is up: every entry and every pick, scored live." while games remain', async () => {
    vi.mocked(getPublicPool).mockResolvedValue(found('2020-01-01T00:00:00.000Z') as never)
    vi.mocked(isBowlPoolOver).mockResolvedValueOnce(false)
    expect((await meta()).description).toBe('The leaderboard is up: every entry and every pick, scored live.')
  })

  it('leaves the entry sheet before the lock open to search (it names nobody)', async () => {
    vi.mocked(getPublicPool).mockResolvedValue(found('2099-01-01T00:00:00.000Z') as never)
    expect((await meta()).robots).toBeUndefined()
  })
})

describe('the public Bowl Buster page', () => {
  it('allows 30 seconds, as the board route does, since after the lock it may wait on a live ESPN sync (so does the private link)', () => {
    expect(maxDuration).toBe(30)
    expect(entrantMaxDuration).toBe(30)
  })

  it('shows the leaderboard once locked', async () => {
    sheet.mockResolvedValue(locked)
    load.mockResolvedValue({ state: 'locked', board: { games: [], entries: [] } as unknown as Board })
    await renderPage()
    expect(screen.getByText('The leaderboard')).toBeInTheDocument()
    expect(load).toHaveBeenCalledWith(expect.anything(), SLUG)
  })

  it('stamps the locked page Final once the pool is over, and Locked before', async () => {
    // The championship with both teams and a score: final, it has a result, so the pool is over.
    const title = { id: 'f', round: 'final', voided: false, home: { id: 'h' }, away: { id: 'a' }, homeScore: 28, awayScore: 20 }
    sheet.mockResolvedValue(locked)
    load.mockResolvedValue({ state: 'locked', board: { games: [{ ...title, status: 'in_progress' }], entries: [] } as unknown as Board })
    await renderPage()
    expect(screen.getByText('Locked')).toBeInTheDocument()
    cleanup()
    load.mockResolvedValue({ state: 'locked', board: { games: [{ ...title, status: 'final' }], entries: [] } as unknown as Board })
    await renderPage()
    expect(screen.getByText('Final')).toBeInTheDocument()
    expect(screen.queryByText('Locked')).not.toBeInTheDocument()
  })

  it('shows the "goes up here shortly" notice, not an error page, when the board fails to load; logs a fixed phrase and the message', async () => {
    sheet.mockResolvedValue(locked)
    load.mockRejectedValue(new Error('statement timeout'))
    await renderPage()
    expect(screen.getByText('3 entries are in. The leaderboard goes up here shortly.')).toBeInTheDocument()
    expect(screen.queryByText('The leaderboard')).not.toBeInTheDocument()
    expect(errSpy).toHaveBeenCalledWith('[bowl/public] board unavailable:', 'statement timeout')
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain(SLUG)
  })
})
