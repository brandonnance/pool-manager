import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { NdDashboardEntry } from '@/lib/data/desperation'
import type { NdWeek } from '@/lib/desperation/types'
import { DesperationContent } from '../desperation-content'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(window.location.search) }))
beforeEach(() => { window.history.replaceState(null, '', '/pools/p1') })

const week = (n: number, status: NdWeek['status']) => ({ id: `w${n}`, season_year: 2026, week_number: n, lock_at: '2026-12-20T18:00:00Z', first_kickoff_at: null, last_kickoff_at: null, status, finalized_at: null }) as NdWeek
const player = (id: string, over: Partial<NdDashboardEntry> = {}): NdDashboardEntry => ({
  id, email: `${id}@example.com`, display_name: id, url: null, active: true, joined_week: 1,
  invite_sent_at: '2026-09-01T00:00:00Z', last_seen_at: '2026-09-02T00:00:00Z', created_at: '2026-09-01T00:00:00Z', ...over,
})
const players = ['Ann', 'Bob', 'Cam', 'Dee', 'Eve', 'Fay'].map((n) => player(n))
const ndPool = { id: 'nd', pool_id: 'p', public_slug: 'office-nfl', season_year: 2026, self_join_enabled: true, allow_midseason_join: true, grand_prize_week: 17, playoff_week: 18 } as never

const show = (over: Partial<Parameters<typeof DesperationContent>[0]> = {}) => render(
  <DesperationContent
    ndPool={ndPool} weeks={[week(1, 'final'), week(2, 'final'), week(3, 'open')]} currentWeek={week(3, 'open')} currentGames={[]}
    entries={players} seasonTotals={{ Ann: 60, Bob: 50, Cam: 40, Dee: 30, Eve: 20, Fay: 10 }} finish={null} viewerEmail="ann@example.com"
    manage={{ header: <h1>Office NFL</h1>, step: 'playing', details: <p>The name card</p>, whoRuns: <p>The people card</p>, asked: 0 }} {...over}
  />,
)
const tab = (name: RegExp) => screen.getByRole('tab', { name })
const panel = () => within(screen.getByRole('tabpanel'))

describe('DesperationContent: the commissioner\'s tabs', () => {
  it('opens on Overview: what needs you, the standings, their own entry, the share link and the figures', () => {
    show({ entries: [...players, player('Gus', { last_seen_at: null }), player('Hal', { active: false, last_seen_at: null })] })
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'Entries', 'Games', 'Settings'])
    expect(panel().getByText('1 player never opened their link.')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Standings' })).getAllByRole('listitem')).toHaveLength(5)
    expect(panel().getByText('Your own entry')).toBeInTheDocument()
    expect(panel().getByText('/desperation/office-nfl')).toBeInTheDocument()
    expect(panel().getAllByRole('definition').map((d) => d.textContent)).toEqual(['7', '6', '2'])
  })

  it('puts the people on Entries, the week on Games, the joining switches on Settings', async () => {
    show()
    await userEvent.click(tab(/Entries/))
    expect(panel().getByLabelText('Add people')).toBeInTheDocument()
    await userEvent.click(tab(/Games/))
    expect(panel().getByRole('button', { name: 'Check scores now' })).toBeInTheDocument()
    expect(panel().getByRole('button', { name: 'Reload the schedule' })).toBeInTheDocument()
    await userEvent.click(tab(/Settings/))
    expect(panel().getAllByRole('switch')).toHaveLength(2)
    expect(panel().getByText('The people card')).toBeInTheDocument()
    expect(panel().getByText('The name card')).toBeInTheDocument()
  })

  it('"See who" opens Entries showing only those people', async () => {
    show({ entries: [...players, player('Gus', { last_seen_at: null }), player('Ivy', { invite_sent_at: null, last_seen_at: null })] })
    await userEvent.click(panel().getByRole('button', { name: /^See who: 1 player was never emailed/ }))
    expect(panel().getAllByText('Ivy').length).toBeGreaterThan(0)
    expect(panel().queryByText('Gus')).not.toBeInTheDocument()
    await userEvent.click(tab(/Overview/))
    await userEvent.click(panel().getByRole('button', { name: /^See who: 1 player never opened/ }))
    expect(panel().getAllByText('Gus').length).toBeGreaterThan(0)
    expect(panel().queryByText('Ivy')).not.toBeInTheDocument()
  })

  it('asks for the schedule, and says what the standings wait for', async () => {
    show({ weeks: [], currentWeek: null, seasonTotals: {}, manage: { header: null, step: 'setup', details: null, whoRuns: null, asked: 1 } })
    expect(panel().getByText('Load the season schedule.')).toBeInTheDocument()
    expect(panel().getByText('1 person asked to help run this pool.')).toBeInTheDocument()
    expect(tab(/Settings/)).toHaveTextContent('Settings1')
    expect(panel().getByText('Standings start when Week 1 is final.')).toBeInTheDocument()
    expect(tab(/Games/)).toHaveTextContent('Games1')
    await userEvent.click(tab(/Games/))
    expect(panel().getByRole('button', { name: 'Load the schedule' })).toBeInTheDocument()
    expect(panel().queryByRole('button', { name: 'Check scores now' })).not.toBeInTheDocument()
  })
})

describe('DesperationContent: a member', () => {
  it('has no tabs and none of the commissioner\'s controls', () => {
    show({ manage: null, entries: [], seasonTotals: {} })
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(screen.queryByText('Needs you')).not.toBeInTheDocument()
    expect(screen.getByText('Schedule')).toBeInTheDocument()
    expect(screen.getByText('/desperation/office-nfl')).toBeInTheDocument()
    expect(screen.getByText('No entries yet.')).toBeInTheDocument()
  })
})
