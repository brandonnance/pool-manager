import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { StandingsPanel } from '../standings-panel'
import { BoardPanel } from '../board-panel'
import { DesperationContent } from '../desperation-content'
import { PlayoffNote } from '../playoff-note'
import { rankByPoints } from '@/lib/desperation/scoring'
import type { BoardEntry, BoardPayload, NdWeek, WeekCell, WeekResult } from '@/lib/desperation/types'
import type { SeasonFinish } from '@/lib/desperation/playoff'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }))

const week = (n: number, status: NdWeek['status']): NdWeek => ({
  id: `w${n}`, season_year: 2026, week_number: n, lock_at: n === 18 ? '2027-01-10T18:00:00Z' : '2027-01-03T18:00:00Z',
  first_kickoff_at: null, last_kickoff_at: null, status, finalized_at: null,
})
const cell = (n: number, result: WeekResult | null, final = false): WeekCell => ({ week_number: n, final, result })
const perfect = (points: number): WeekResult => ({ state: 'perfect', right: 5, counted: 5, points, pointsLabel: 'pts' })
const alive = (points: number): WeekResult => ({ state: 'alive', right: 1, counted: 4, points, pointsLabel: 'max' })
const busted: WeekResult = { state: 'busted', right: 2, counted: 3, points: 0, pointsLabel: 'pts' }

/** Ann won the season, Bob made the playoff, Cam (me) did not. */
function entries(w18: { ann: WeekResult | null; bob: WeekResult | null; cam: WeekResult | null }): BoardEntry[] {
  const one = (id: string, name: string, seasonPoints: number, r: WeekResult | null, isMe = false): BoardEntry => ({
    id, name, isMe, pickCount: null, picks: {}, score: null, seasonPoints, weekly: [cell(17, perfect(15), true), cell(18, r)],
  })
  return [one('cam', 'Cam', 70, w18.cam, true), one('bob', 'Bob', 112, w18.bob), one('ann', 'Ann', 131, w18.ann)]
}

function board(over: Partial<BoardPayload> = {}): BoardPayload {
  return {
    week: week(18, 'open'), games: [], countsVisible: false,
    entries: entries({ ann: null, bob: null, cam: alive(10) }),
    currentWeek: 18, nextOpenWeek: null,
    weeks: [week(17, 'final'), week(18, 'open')].map((w) => ({ week_number: w.week_number, status: w.status, lock_at: w.lock_at })),
    serverNow: '2027-01-06T12:00:00Z', seasonWeek: 17, playoffWeek: 18,
    finish: { championIds: ['ann'], playoffIds: ['ann', 'bob'], result: null },
    ...over,
  }
}
function over(points: Record<string, number>, winnerIds: string[]): SeasonFinish {
  return {
    championIds: ['ann'], playoffIds: ['ann', 'bob'],
    result: { rows: rankByPoints(Object.entries(points).map(([entryId, p]) => ({ entryId, points: p }))), winnerIds },
  }
}
const list = (name: RegExp) => within(screen.getByRole('region', { name }))
const rowsOf = (name: RegExp) => list(name).getAllByRole('listitem').map((li) => li.textContent)

describe('Standings once the season is over', () => {
  it('shows the playoff first, then the final season with the champion marked', () => {
    render(<StandingsPanel board={board()} />)
    const regions = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label') ?? r.querySelector('h2')?.textContent)
    expect(regions).toEqual(['Week 18 playoff', 'Final season standings'])
    expect(list(/playoff/i).queryByText(/Cam/)).not.toBeInTheDocument()
    expect(list(/season/i).getByText(/Cam/)).toBeInTheDocument()
    expect(list(/season/i).getAllByText('Champion')).toHaveLength(1)
    expect(list(/season/i).getByText('Champion').closest('li')).toHaveTextContent('Ann')
  })

  it('the season list carries no Week 18 result', () => {
    render(<StandingsPanel board={board()} />)
    expect(within(screen.getByTestId('week-detail-cam')).queryByText('Week 18')).not.toBeInTheDocument()
    expect(list(/season/i).queryAllByRole('img', { name: /week 18/i })).toHaveLength(0)
  })

  it('before the Week 18 lock nobody else\'s week shows, and there are no places', () => {
    render(<StandingsPanel board={board()} />)
    expect(list(/playoff/i).getAllByText(/hidden until lock/i)).toHaveLength(2)
    expect(list(/playoff/i).queryByText(/^T?\d+$/)).not.toBeInTheDocument()
  })

  it('while Week 18 is played, the most still possible comes first and a bust shows zero', () => {
    render(<StandingsPanel board={board({ countsVisible: true, entries: entries({ ann: busted, bob: alive(10), cam: alive(21) }) })} />)
    const rows = rowsOf(/playoff/i)
    expect(rows[0]).toMatch(/Bob.*10max/)
    expect(rows[1]).toMatch(/Ann.*0busted/)
  })

  it('when Week 18 is over, shows places, points and the winner', () => {
    render(<StandingsPanel board={board({ countsVisible: true, finish: over({ bob: 15, ann: 0 }, ['bob']) })} />)
    const rows = rowsOf(/playoff/i)
    expect(rows[0]).toMatch(/^1.*Bob.*Winner.*15/)
    expect(rows[1]).toMatch(/^2.*Ann.*0/)
    expect(list(/playoff/i).getAllByText('Winner')).toHaveLength(1)
  })

  it('names no winner when nobody in the playoff scored', () => {
    render(<StandingsPanel board={board({ countsVisible: true, finish: over({ ann: 0, bob: 0 }, []) })} />)
    expect(screen.queryByText('Winner')).not.toBeInTheDocument()
    expect(list(/playoff/i).getByText(/nobody in the playoff scored/i)).toBeInTheDocument()
    expect(rowsOf(/playoff/i)[0]).toMatch(/^T1/)
  })

  it('with Week 17 still unfinished in Week 18, says what the season is waiting for', () => {
    render(<StandingsPanel board={board({ finish: null })} />)
    expect(screen.queryByText(/week 18 points join the season/i)).not.toBeInTheDocument()
    expect(screen.getByText(/playoff is set when week 17's last game ends/i)).toBeInTheDocument()
    expect(screen.queryAllByRole('img', { name: /week 18/i })).toHaveLength(0)
  })
})

describe('Week 18 board', () => {
  const nav = { viewWeek: 18, onChangeWeek: () => {} }

  it('lists the playoff first, then everyone playing for fun', () => {
    render(<BoardPanel board={board()} {...nav} />)
    expect(list(/playoff/i).getAllByRole('listitem')).toHaveLength(2)
    expect(rowsOf(/playing for fun/i)).toEqual([expect.stringContaining('Cam')])
  })

  it('is one list in every other week, and before the playoff is set', () => {
    const { rerender } = render(<BoardPanel board={board({ week: week(17, 'final') })} {...nav} />)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    rerender(<BoardPanel board={board({ finish: null })} {...nav} />)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })
})

describe('PlayoffNote on the Picks tab', () => {
  const asMe = (id: string) => board({ entries: board().entries.map((e) => ({ ...e, isMe: e.id === id })) })

  it('tells each player which group they are in', () => {
    const { rerender } = render(<PlayoffNote board={asMe('bob')} />)
    expect(screen.getByText(/you're in the week 18 playoff/i)).toBeInTheDocument()
    rerender(<PlayoffNote board={asMe('cam')} />)
    expect(screen.getByText(/picking week 18 for fun/i)).toBeInTheDocument()
  })

  it('before the playoff is set, says how it will be', () => {
    render(<PlayoffNote board={board({ finish: null })} />)
    expect(screen.getByText(/top 10 after week 17/i)).toBeInTheDocument()
  })

  it('says nothing in other weeks or once Week 18 is over', () => {
    const { container, rerender } = render(<PlayoffNote board={board({ week: week(17, 'open') })} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<PlayoffNote board={board({ week: week(18, 'final') })} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('the commissioner page', () => {
  const person = (id: string, name: string) => ({
    id, email: `${id}@example.com`, display_name: name, url: null, active: true, joined_week: 1, invite_sent_at: null, last_seen_at: null, created_at: '2026-09-01T00:00:00Z',
  })
  const show = (finish: SeasonFinish | null) => render(
    <DesperationContent
      ndPool={{ id: 'nd', pool_id: 'p', public_slug: 'x', season_year: 2026, self_join_enabled: true, allow_midseason_join: true, grand_prize_week: 17, playoff_week: 18 } as never}
      weeks={[]} currentWeek={null} currentGames={[]} entries={[person('ann', 'Ann'), person('bob', 'Bob'), person('cam', 'Cam')]}
      seasonTotals={{ ann: 131, bob: 112, cam: 70 }} finish={finish} viewerEmail={null} manage={{ header: null, step: 'playing', details: null, whoRuns: null, asked: 0 }}
    />
  )

  it('shows one list until the season is over', () => {
    show(null)
    expect(rowsOf(/^standings$/i)).toHaveLength(3)
    expect(screen.queryByRole('region', { name: /playoff/i })).not.toBeInTheDocument()
  })

  it('shows who is in the playoff without any points while it is played', () => {
    show({ championIds: ['ann'], playoffIds: ['ann', 'bob'], result: null })
    expect(rowsOf(/playoff/i)).toEqual([expect.stringMatching(/^Ann$/), expect.stringMatching(/^Bob$/)])
    expect(rowsOf(/final season/i)[0]).toMatch(/Ann.*Champion.*131/)
  })

  it('shows the result when it is over', () => {
    show(over({ bob: 15, ann: 0 }, ['bob']))
    expect(rowsOf(/playoff/i)[0]).toMatch(/Bob.*Winner.*15/)
  })
})
