import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StandingsPanel } from '../standings-panel'
import type { BoardPayload, BoardEntry, NdWeek } from '@/lib/desperation/types'
import type { WeekCell } from '@/lib/desperation/history'

const W1: NdWeek = { id: 'w1', season_year: 2026, week_number: 1, lock_at: '2026-09-13T17:00:00Z', first_kickoff_at: null, last_kickoff_at: null, status: 'final', finalized_at: '2026-09-15T03:00:00Z' }
const W2: NdWeek = { id: 'w2', season_year: 2026, week_number: 2, lock_at: '2026-09-20T17:00:00Z', first_kickoff_at: null, last_kickoff_at: null, status: 'open', finalized_at: null }

function entry(id: string, name: string, seasonPoints: number, weekly: WeekCell[], isMe = false): BoardEntry {
  return { id, name, isMe, pickCount: null, picks: {}, score: null, seasonPoints, weekly }
}

const perfect28: WeekCell = { week_number: 1, final: true, result: { state: 'perfect', right: 7, counted: 7, points: 28, pointsLabel: 'pts' } }
const busted: WeekCell = { week_number: 1, final: true, result: { state: 'busted', right: 4, counted: 5, points: 0, pointsLabel: 'pts' } }
const hidden: WeekCell = { week_number: 2, final: false, result: null }
const myLive: WeekCell = { week_number: 2, final: false, result: { state: 'alive', right: 1, counted: 3, points: 6, pointsLabel: 'max' } }

function board(entries: BoardEntry[]): BoardPayload {
  return {
    week: W2,
    games: [],
    countsVisible: false,
    entries,
    currentWeek: 2,
    nextOpenWeek: null,
    weeks: [W1, W2].map((w) => ({ week_number: w.week_number, status: w.status, lock_at: w.lock_at })),
    serverNow: '2026-09-15T12:00:00Z',
    seasonWeek: 17,
    playoffWeek: 18,
    finish: null,
  }
}

const derek = entry('d', 'Derek', 28, [perfect28, hidden])
const me = entry('m', 'Brandon', 0, [busted, myLive], true)

describe('StandingsPanel', () => {
  it('ranks players by season points and shows a week strip on every row', () => {
    render(<StandingsPanel board={board([me, derek])} />)
    const rows = screen.getAllByRole('listitem')
    expect(within(rows[0]).getByText('Derek')).toBeInTheDocument()
    expect(within(rows[1]).getByText(/Brandon/)).toBeInTheDocument()
    expect(within(rows[0]).getAllByRole('img')).toHaveLength(2)
  })

  it('opens my own row by default with a line per played week', () => {
    render(<StandingsPanel board={board([me, derek])} />)
    const detail = screen.getByTestId('week-detail-m')
    expect(within(detail).getByText('Week 1')).toBeInTheDocument()
    expect(within(detail).getByText('Week 2')).toBeInTheDocument()
    expect(within(detail).getByText('4/5')).toBeInTheDocument()
    expect(within(detail).getByText('1/3')).toBeInTheDocument()
    expect(screen.queryByTestId('week-detail-d')).not.toBeInTheDocument()
  })

  it('tapping another player opens their weeks, with the current week still hidden', async () => {
    const user = userEvent.setup()
    render(<StandingsPanel board={board([me, derek])} />)

    await user.click(screen.getByRole('button', { name: /derek/i }))

    const detail = screen.getByTestId('week-detail-d')
    expect(within(detail).getByText('7/7')).toBeInTheDocument()
    expect(within(detail).getByText(/hidden/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /derek/i })).toHaveAttribute('aria-expanded', 'true')
  })

  it('a busted week shows a red 0 with the same unit as every other week, not the word busted', () => {
    render(<StandingsPanel board={board([me, derek])} />)
    const detail = screen.getByTestId('week-detail-m')
    expect(within(detail).queryByText(/busted/i)).not.toBeInTheDocument()
    const week1 = within(detail).getByText('Week 1').closest('li')!
    expect(within(week1).getByText('0')).toHaveClass('text-stamp')
    expect(within(week1).getByText('pts')).toBeInTheDocument()
    const week2 = within(detail).getByText('Week 2').closest('li')!
    expect(within(week2).getByText('6')).toBeInTheDocument()
    expect(within(week2).getByText('max')).toBeInTheDocument()
  })

  it('tapping an open row closes it', async () => {
    const user = userEvent.setup()
    render(<StandingsPanel board={board([me, derek])} />)

    await user.click(screen.getByRole('button', { name: /brandon/i }))

    expect(screen.queryByTestId('week-detail-m')).not.toBeInTheDocument()
  })

  it('shows an empty message with no entries', () => {
    render(<StandingsPanel board={board([])} />)
    expect(screen.getByText(/no entries yet/i)).toBeInTheDocument()
  })
})
