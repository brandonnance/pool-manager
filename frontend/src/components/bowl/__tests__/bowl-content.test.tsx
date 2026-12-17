import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { pool25, rows2025 } from '@/lib/bowl/__tests__/helpers'
import { bowlView } from '@/lib/pools/status-view'
import type { BowlDashboardData } from '@/lib/data/bowl'
import { BowlContent } from '../bowl-content'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(window.location.search) }))

const BEFORE = '2026-12-08T12:00:00Z'
const AFTER = '2026-12-13T12:00:00Z'
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(BEFORE)); window.history.replaceState(null, '', '/pools/p1') })
afterEach(() => { vi.useRealTimers() })

const person = (id: string, over: Partial<BowlDashboardData['entrants'][number]> = {}): BowlDashboardData['entrants'][number] => ({
  id, name: `Person ${id}`, email: `${id}@example.com`, active: true, entryCount: 1, entries: [{ id: `e-${id}`, entryName: `Entry ${id}`, verified: true }],
  confirmation_sent_at: '2026-12-06T10:00:00Z', confirmation_error: null, created_at: '2026-12-06T10:00:00Z', owes: 0, repick_notice_sent_at: null, repick_notice_error: null, ...over,
})
const unverified = (id: string) => person(id, { entries: [{ id: `e-${id}`, entryName: `Entry ${id}`, verified: false }] })

const games = rows2025.map((g) => ({ ...g, status: 'scheduled', home_score: null, away_score: null }))
function show(over: Partial<BowlDashboardData> = {}, asked = 0) {
  const data: BowlDashboardData = {
    bowlPool: { ...pool25, entries_open: true }, poolStatus: 'open', games, entryCount: 3, entrants: [person('a'), unverified('b'), unverified('c')],
    owed: { people: 0, entries: 0, notEmailed: 0, skipped: 0 }, finish: { over: false, headline: null, detail: null, open: [] }, top: [], ...over,
  }
  const view = bowlView({ status: data.poolStatus, archived: false, ...data }, new Date())
  return render(<BowlContent data={data} blockers={view.blockers} manage={{ header: <h1>Office Bowls</h1>, step: view.step, details: <p>The name card</p>, whoRuns: <p>The people card</p>, asked }} />)
}
const tab = (name: RegExp) => screen.getByRole('tab', { name })
const panel = () => within(screen.getByRole('tabpanel'))

describe('BowlContent: the tabs', () => {
  it('opens on Overview: what needs you, the standings, the share link and three figures', () => {
    show()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'Entries2', 'Games', 'Settings'])
    expect(panel().getByText('2 entries are not verified.')).toBeInTheDocument()
    expect(panel().getByText('Standings start with the first game.')).toBeInTheDocument()
    expect(panel().getByText(`/bowls/${pool25.public_slug}`)).toBeInTheDocument()
    expect(panel().getAllByRole('definition').map((d) => d.textContent)).toEqual(['3', '1', '0'])
  })

  it('puts the people on Entries, the schedule and seeds on Games, the switch on Settings', async () => {
    show()
    await userEvent.click(tab(/Entries/))
    expect(panel().getAllByText('Person a').length).toBeGreaterThan(0)
    await userEvent.click(tab(/Games/))
    expect(panel().getByRole('button', { name: 'Check scores now' })).toBeInTheDocument()
    expect(panel().getByText('Playoff seeds')).toBeInTheDocument()
    await userEvent.click(tab(/Settings/))
    expect(panel().getByRole('switch', { name: /change their picks until the lock/i })).toBeEnabled()
    expect(panel().getByText('The people card')).toBeInTheDocument()
    expect(panel().getByText('The name card')).toBeInTheDocument()
  })

  it('says when someone asked to help run the pool', () => {
    show({}, 1)
    expect(panel().getByText('1 person asked to help run this pool.')).toBeInTheDocument()
    expect(tab(/Settings/)).toHaveTextContent('Settings1')
  })

  it('"See who" opens Entries showing only those people', async () => {
    show()
    await userEvent.click(panel().getByRole('button', { name: /^See who: 2 entries/ }))
    expect(panel().getByRole('switch', { name: 'Not verified only' })).toBeChecked()
    expect(panel().queryByText('Person a')).not.toBeInTheDocument()
    expect(panel().getAllByText('Person b').length).toBeGreaterThan(0)
  })

  it('puts the seeds first, and a number on Games, until they are confirmed', async () => {
    show({ bowlPool: { ...pool25, entries_open: false, seeds_confirmed: false }, entrants: [], entryCount: 0 })
    expect(tab(/Games/)).toHaveTextContent('Games1')
    await userEvent.click(tab(/Games/))
    const seeds = panel().getByText('Playoff seeds')
    expect(seeds.compareDocumentPosition(panel().getByText('Schedule')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('BowlContent: after the lock', () => {
  beforeEach(() => { vi.setSystemTime(new Date(AFTER)) })
  const top = [{ id: 'e-a', name: 'Entry a', place: 'T1', total: 12 }, { id: 'e-b', name: 'Entry b', place: 'T1', total: -4 }]

  it('shows the top of the standings with a way to the full leaderboard', () => {
    show({ top })
    const list = within(screen.getByRole('region', { name: 'Standings' }))
    expect(list.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['T1Entry a12', 'T1Entry b−4'])
    expect(list.getByRole('link', { name: 'See the full leaderboard' })).toHaveAttribute('href', `/bowls/${pool25.public_slug}`)
  })

  it('says so when the standings could not be read', () => {
    show({ top: null })
    expect(screen.getByText('The standings could not be read just now. Reload this page.')).toBeInTheDocument()
  })

  it('calls them final once the pool is finished', () => {
    show({ top, poolStatus: 'completed' })
    expect(screen.getByRole('region', { name: 'Final standings' })).toBeInTheDocument()
    expect(panel().getByText('Nothing needs you right now.')).toBeInTheDocument()
  })
})
