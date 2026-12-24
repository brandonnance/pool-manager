import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { PlayoffContent } from '../playoff-content'
import { SingleGameContent } from '../single-game-content'
import type { Moment } from '@/lib/squares/win-moments'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), useSearchParams: () => new URLSearchParams(window.location.search) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

/** Every write the page makes through the browser client */
const writes: Array<{ table: string; change: unknown; where: unknown[] }> = []
let writeError: { message: string; code?: string } | null = null
vi.mock('@/lib/supabase/client', () => {
  const channel = { on: () => channel, subscribe: () => channel }
  return {
    createClient: () => ({
      channel: () => channel,
      removeChannel: vi.fn(),
      from: (table: string) => {
        let write: (typeof writes)[number] | null = null
        const query: Record<string, unknown> = {}
        const chain = (...args: unknown[]) => { write?.where.push(...args); return query }
        Object.assign(query, {
          select: chain, eq: chain, not: chain, in: chain, order: chain,
          update: (change: unknown) => { write = { table, change, where: [] }; writes.push(write); return query },
          then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: write ? writeError : null }).then(resolve),
        })
        return query
      },
    }),
  }
})

beforeEach(() => { writes.length = 0; writeError = null; refresh.mockClear(); window.history.replaceState(null, '', '/pools/p1') })

const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const square = (i: number, name: string | null, verified = true) => ({ id: `s${i}`, row_index: Math.floor(i / 10), col_index: i % 10, participant_name: name, verified })
// Ann has two squares (one to verify), Bob one, Cam one to verify
const squares = [square(0, 'Ann'), square(1, 'ann', false), square(2, 'Bob'), square(3, 'Cam', false)]
const game = (id: string, over = {}) => ({
  id, game_name: `Game ${id}`, home_team: 'Chiefs', away_team: 'Eagles', home_score: null, away_score: null, halftime_home_score: null, halftime_away_score: null,
  round: 'wild_card', status: 'scheduled', pays_halftime: false, display_order: 1, espn_game_id: null, current_period: null, current_clock: null, game_time: '2099-01-10T00:30:00Z', included: true, ...over,
})
const winner = (id: string, name: string, gameId = 'g1') => ({ id, sq_game_id: gameId, square_id: 's0', win_type: 'normal', payout: null, winner_name: name })
const manage = { header: <h1>Office Squares</h1>, step: 'accepting' as const, details: <p>The name card</p>, whoRuns: <p>The people card</p>, asked: 0 }
const base = {
  sqPoolId: 'sq-1', poolId: 'p1', publicSlug: 'office', numbersLocked: false, reverseScoring: false, rowNumbers: null, colNumbers: null, gridSize: 10 as const,
  mode: 'full_playoff', eventType: 'nfl_playoffs', poolStatus: 'draft', squares, games: [game('g1'), game('g2')], winners: [], manage,
}
const locked = { numbersLocked: true, rowNumbers: digits, colNumbers: digits, poolStatus: 'locked', manage: { ...manage, step: 'playing' as const } }
const show = (over = {}) => render(<PlayoffContent {...base} {...over} />)

const tab = (name: RegExp) => screen.getByRole('tab', { name })
const panel = () => within(screen.getByRole('tabpanel'))
const open = async (name: RegExp) => { await userEvent.click(tab(name)); return panel() }

describe('Squares: the Overview tab', () => {
  it('says what needs you and gives the link and the figures', () => {
    show()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'Grid2', 'Games', 'Settings'])
    expect(panel().getByText('96 squares are still open.')).toBeInTheDocument()
    expect(panel().getByText('2 people are not verified.')).toBeInTheDocument()
    expect(panel().getByText('Standings start with the first game.')).toBeInTheDocument()
    expect(panel().getByText('/view/office')).toBeInTheDocument()
    expect(panel().getAllByRole('definition').map((d) => d.textContent)).toEqual(['4', '2', '0'])
  })

  it('lists who has won most, level people sharing a place', () => {
    show({ ...locked, games: [game('g1', { status: 'final' }), game('g2', { status: 'final' }), game('g3', { status: 'final', included: false })], winners: [winner('w1', 'Ann'), winner('w2', 'Bob'), winner('w3', 'Ann', 'g2'), winner('w4', 'Cam', 'g2')] })
    const rows = within(screen.getByRole('region', { name: 'Standings' })).getAllByRole('listitem').map((li) => li.textContent)
    expect(rows[0]).toMatch(/^1Ann2 wins/)
    expect(rows[1]).toMatch(/^T2Bob1 win/)
    expect(rows[2]).toMatch(/^T2Cam1 win/)
    expect(panel().getAllByRole('definition')[2]).toHaveTextContent('2')
  })
})

describe('Squares: the Grid tab', () => {
  it('has the grid, then one line for each person', async () => {
    show()
    const p = await open(/Grid/)
    expect(p.getAllByRole('button', { name: /click to assign/i })).toHaveLength(96)
    expect(p.getByRole('checkbox', { name: 'Bob verified' })).toBeChecked()
    expect(p.getByRole('checkbox', { name: 'Ann verified' })).toBePartiallyChecked()
    expect(p.getByRole('checkbox', { name: 'Cam verified' })).not.toBeChecked()
    expect(p.getByText('2 squares, 1 verified')).toBeInTheDocument()
  })

  it('a link to one person opens the Grid tab on their name, brought into view under the grid', async () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    window.history.replaceState(null, '', '/pools/p1?tab=entries&person=s1')
    show()
    expect(panel().getByLabelText('Search names')).toHaveValue('ann')
    expect(panel().getAllByRole('checkbox')).toHaveLength(1)
    expect(scroll).toHaveBeenCalledTimes(1)
  })

  it('"See who" shows only the people not verified, and search narrows by name', async () => {
    show()
    await userEvent.click(panel().getByRole('button', { name: /^See who/ }))
    expect(panel().queryByRole('checkbox', { name: 'Bob verified' })).not.toBeInTheDocument()
    await userEvent.type(panel().getByLabelText('Search names'), 'ca')
    expect(panel().getAllByRole('checkbox')).toHaveLength(1)
    await userEvent.click(panel().getByRole('button', { name: /^All/ }))
    await userEvent.clear(panel().getByLabelText('Search names'))
    await userEvent.type(panel().getByLabelText('Search names'), 'zz')
    expect(panel().getByText('Nobody matches.')).toBeInTheDocument()
  })

  it('checking a person verifies every square they have', async () => {
    show()
    const p = await open(/Grid/)
    await userEvent.click(p.getByRole('checkbox', { name: 'Ann verified' }))
    expect(writes).toEqual([{ table: 'sq_squares', change: { verified: true }, where: ['id', ['s0', 's1']] }])
    await userEvent.click(p.getByRole('checkbox', { name: 'Bob verified' }))
    expect(writes[1]).toEqual({ table: 'sq_squares', change: { verified: false }, where: ['id', ['s2']] })
  })

  it('keeps the box checked once saved, without waiting for the live update, and the count follows', async () => {
    show()
    const p = await open(/Grid/)
    await userEvent.click(p.getByRole('checkbox', { name: 'Cam verified' }))
    await new Promise((r) => setTimeout(r, 50))
    expect(p.getByRole('checkbox', { name: 'Cam verified' })).toBeChecked()
    expect(tab(/Grid/)).toHaveTextContent('Grid1')
  })

  it('puts the box back and says so when the save fails', async () => {
    const { toast } = await import('sonner')
    writeError = { message: 'nope' }
    show()
    const p = await open(/Grid/)
    await userEvent.click(p.getByRole('checkbox', { name: 'Cam verified' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Cam was not changed: nope'))
    await waitFor(() => expect(p.getByRole('checkbox', { name: 'Cam verified' })).not.toBeChecked())
  })

  it('has Add people until the pool is finished', async () => {
    const { unmount } = show()
    await userEvent.click((await open(/Grid/)).getByRole('button', { name: 'Add people' }))
    expect(await screen.findByRole('dialog', { name: 'Add people' })).toBeInTheDocument()
    unmount()
    window.history.replaceState(null, '', '/pools/p1')
    show({ ...locked, poolStatus: 'completed', manage: { ...manage, step: 'finished' } })
    expect((await open(/Grid/)).queryByRole('button', { name: 'Add people' })).not.toBeInTheDocument()
  })
})

describe('Squares: the Games tab', () => {
  it('says why there is no score entry before the numbers are locked', async () => {
    show()
    expect((await open(/Games/)).getByText('2 games are in this pool. They show here, with their scores, once the numbers are locked.')).toBeInTheDocument()
  })
  it('has the games once they are', async () => {
    show(locked)
    const p = await open(/Games/)
    expect(p.getByText('Game g1')).toBeInTheDocument()
    expect(p.getByText('2 games. Scores update by themselves.')).toBeInTheDocument()
  })
})

describe('Squares: the Settings tab', () => {
  it('has who runs the pool, and Overview says when someone asked', async () => {
    show({ manage: { ...manage, asked: 2 } })
    expect(tab(/Settings/)).toHaveTextContent('Settings2')
    await userEvent.click(panel().getByRole('button', { name: /^See who: 2 people asked/ }))
    expect(tab(/Settings/)).toHaveAttribute('aria-selected', 'true')
    expect(panel().getByText('The people card')).toBeInTheDocument()
    expect(panel().getByText('The name card')).toBeInTheDocument()
  })
  it('asks in the site\'s own dialog before changing reversed digits once the numbers are out', async () => {
    const pop = vi.spyOn(window, 'confirm')
    show(locked)
    await userEvent.click((await open(/Settings/)).getByRole('switch', { name: /count reversed digits too/i }))
    expect(writes).toEqual([])
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Count them' }))
    expect(writes).toEqual([{ table: 'sq_pools', change: { reverse_scoring: true }, where: ['id', 'sq-1'] }])
    expect(pop).not.toHaveBeenCalled()
  })
  it('changes at once before that, and not at all once a game has started', async () => {
    const { unmount } = show()
    await userEvent.click((await open(/Settings/)).getByRole('switch', { name: /count reversed digits too/i }))
    expect(writes).toHaveLength(1)
    unmount()
    show({ ...locked, games: [game('g1', { status: 'in_progress' })] })
    expect(panel().getByRole('switch', { name: /count reversed digits too/i })).toBeDisabled()
    expect(panel().getByText("This can't change now that a game has started.")).toBeInTheDocument()
  })

  it('changes the link address until the numbers are locked', async () => {
    const { unmount } = show()
    const p = await open(/Settings/)
    expect(p.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.clear(p.getByLabelText('Share link address'))
    await userEvent.type(p.getByLabelText('Share link address'), 'new-office')
    await userEvent.click(p.getByRole('button', { name: 'Save' }))
    expect(writes).toEqual([{ table: 'sq_pools', change: { public_slug: 'new-office' }, where: ['id', 'sq-1'] }])
    unmount()
    show(locked)
    expect(panel().getByLabelText('Share link address')).toBeDisabled()
    expect(panel().getByText('Fixed now that the numbers are locked.')).toBeInTheDocument()
  })
  it('says so when another pool has that address', async () => {
    writeError = { message: 'duplicate key', code: '23505' }
    show({ publicSlug: null })
    const p = await open(/Settings/)
    await userEvent.type(p.getByLabelText('Share link address'), 'taken')
    await userEvent.click(p.getByRole('button', { name: 'Save' }))
    expect(await p.findByText('Another pool already uses that address. Try a different one.')).toBeInTheDocument()
  })

  it('offers the test fill to a super admin only, and asks first', async () => {
    const { unmount } = show()
    expect((await open(/Settings/)).queryByRole('button', { name: /made-up names/i })).not.toBeInTheDocument()
    unmount()
    show({ isSuperAdmin: true })
    await userEvent.click(panel().getByRole('button', { name: /made-up names/i }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('96 open squares')
    expect(writes).toEqual([])
  })
})

describe('Squares: a member', () => {
  it('has no tabs: the grid, the winners and the pool info, as before', () => {
    show({ ...locked, manage: null, winners: [winner('w1', 'Ann')] })
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.getByText('Squares Grid')).toBeInTheDocument()
    expect(screen.getByText('Winners')).toBeInTheDocument()
    expect(screen.getByText('Pool Info')).toBeInTheDocument()
    expect(screen.queryByText('People on the grid')).not.toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })
})

describe('Squares: a single game', () => {
  const single = { ...base, mode: 'single_game', scoringMode: 'quarter', winMoments: ['q1', 'halftime', 'q3', 'final'] as Moment[], games: [{ ...game('g1', { round: 'single' }), q1_home_score: null, q1_away_score: null, q3_home_score: null, q3_away_score: null }], scoreChanges: [] }
  it('has who runs the pool on Settings too', async () => {
    render(<SingleGameContent {...single} />)
    expect((await open(/Settings/)).getByText('The people card')).toBeInTheDocument()
    expect((await open(/Settings/)).getByText('The name card')).toBeInTheDocument()
  })
  it('has the same four tabs', async () => {
    render(<SingleGameContent {...single} />)
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'Grid2', 'Games', 'Settings'])
    expect((await open(/Grid/)).getByText('People on the grid')).toBeInTheDocument()
    expect((await open(/Games/)).getByText('Eagles at Chiefs. The score sheet opens here once the numbers are locked.')).toBeInTheDocument()
    expect((await open(/Settings/)).getByText('Single Game, 10×10 grid')).toBeInTheDocument()
  })
  it('changes when a winner is picked until the game starts, with one Save', async () => {
    const { rerender } = render(<SingleGameContent {...single} />)
    const p = await open(/Settings/)
    expect(p.queryByRole('button', { name: 'Save when winners are picked' })).not.toBeInTheDocument()
    await userEvent.click(p.getByRole('button', { name: 'Q1' }))
    await userEvent.click(p.getByRole('button', { name: 'Q3' }))
    expect(writes).toEqual([])
    await userEvent.click(p.getByRole('button', { name: 'Save when winners are picked' }))
    expect(writes).toEqual([{ table: 'sq_pools', change: { scoring_mode: 'quarter', win_moments: ['halftime', 'final'] }, where: ['id', 'sq-1', 'id'] }])
    // Nothing came back: the database let no row change, and the screen says so
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    rerender(<SingleGameContent {...single} winMoments={['halftime', 'final']} />)
    expect(p.getByRole('button', { name: 'Q1' })).toHaveAttribute('aria-pressed', 'false')
    expect(p.queryByRole('button', { name: 'Save when winners are picked' })).not.toBeInTheDocument()
  })
  it('a change the database refuses says why, and keeps the choice on screen', async () => {
    writeError = { message: 'The game has started, so when winners are picked cannot change' }
    render(<SingleGameContent {...single} />)
    const p = await open(/Settings/)
    await userEvent.click(p.getByRole('button', { name: 'Q1' }))
    await userEvent.click(p.getByRole('button', { name: 'Save when winners are picked' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(writeError?.message))
    expect(refresh).toHaveBeenCalled()
    expect(p.getByRole('button', { name: 'Q1' })).toHaveAttribute('aria-pressed', 'false')
    expect(p.getByRole('button', { name: 'Save when winners are picked' })).toBeEnabled()
  })
  it('asks first once the numbers are drawn', async () => {
    render(<SingleGameContent {...single} {...locked} />)
    const p = await open(/Settings/)
    await userEvent.click(p.getByRole('checkbox', { name: 'Also every time the score changes' }))
    await userEvent.click(p.getByRole('button', { name: 'Save when winners are picked' }))
    expect(writes).toEqual([])
    const box = within(screen.getByRole('alertdialog'))
    expect(box.getByText(/every score, Q1, halftime, Q3 and the final/)).toBeInTheDocument()
    await userEvent.click(box.getByRole('button', { name: 'Change it' }))
    expect(writes[0].change).toEqual({ scoring_mode: 'hybrid', win_moments: ['q1', 'halftime', 'q3', 'final'] })
  })
  it.each([['a game under way', { status: 'in_progress' }, 'locked'], ['a finished pool', { status: 'final' }, 'completed']])('shows the rule but cannot change it: %s', async (_, over, poolStatus) => {
    render(<SingleGameContent {...single} {...locked} poolStatus={poolStatus} games={[{ ...single.games[0], ...over }]} />)
    const p = await open(/Settings/)
    for (const name of ['Q1', 'Half', 'Q3', 'Final']) expect(p.getByRole('button', { name })).toBeDisabled()
    expect(p.getByRole('checkbox', { name: 'Also every time the score changes' })).toBeDisabled()
  })
  it('the game card shows only the moments that count', async () => {
    const { rerender } = render(<SingleGameContent {...single} {...locked} winMoments={['halftime', 'final']} />)
    const p = await open(/Games/)
    const strip = () => p.queryByTestId('moments')?.textContent
    expect(strip()).toBe('Half- - -Final- - -')
    rerender(<SingleGameContent {...single} {...locked} winMoments={['final']} />)
    expect(strip()).toBeUndefined()
  })
  it('has the score sheet once the numbers are locked', async () => {
    render(<SingleGameContent {...single} {...locked} />)
    expect((await open(/Games/)).getByText('Game')).toBeInTheDocument()
  })
  it('a member sees no tabs', () => {
    render(<SingleGameContent {...single} {...locked} manage={null} />)
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.getByText('Wins')).toBeInTheDocument()
  })
})

describe('Squares: a 5×5 grid', () => {
  const at = (i: number, name: string | null) => ({ id: `f${i}`, row_index: Math.floor(i / 5), col_index: i % 5, participant_name: name, verified: true })
  const five = { gridSize: 5 as const, squares: Array.from({ length: 24 }, (_, i) => at(i, `Person ${i}`)) }
  const drawn = [7, 2, 0, 9, 4, 1, 8, 3, 6, 5]

  it('draws 25 squares and counts to 25 everywhere', async () => {
    show({ ...five, isSuperAdmin: true })
    expect(panel().getByText('1 square is still open.')).toBeInTheDocument()
    const p = await open(/Grid/)
    expect(p.getAllByRole('button', { name: /click to (assign|edit)/i })).toHaveLength(25)
    expect(p.getByText('available').textContent).toBe('1 available')
    expect(p.getAllByText('?')).toHaveLength(10)
    expect(p.queryByRole('button', { name: 'Zoom' })).not.toBeInTheDocument()
    const s = await open(/Settings/)
    expect(s.getByText('NFL Playoffs, 5×5 grid')).toBeInTheDocument()
    await userEvent.click(s.getByRole('button', { name: /made-up names/i }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('the 1 open square')
  })

  it('heads each row and column with its two digits', async () => {
    show({ ...five, ...locked, rowNumbers: drawn, colNumbers: digits })
    const p = await open(/Grid/)
    for (const head of ['2 · 7', '0 · 9', '1 · 4', '3 · 8', '5 · 6', '0 · 1', '2 · 3', '4 · 5', '6 · 7', '8 · 9']) expect(p.getByText(head)).toBeInTheDocument()
  })

  it('names the winner of a game by its own rows and columns', async () => {
    show({ ...five, ...locked, rowNumbers: drawn, games: [game('g1', { status: 'final', home_score: 27, away_score: 13 })] })
    // 7 is on the first row, 3 on the second column
    expect((await open(/Games/)).getByText('Person 1')).toBeInTheDocument()
  })

  it('offers only its own open squares to add people to, and nothing once it is full', async () => {
    const { unmount } = show(five)
    await userEvent.click((await open(/Grid/)).getByRole('button', { name: 'Add people' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Add people' }))
    expect(dialog.getAllByTitle(/^Square \d\d - /)).toHaveLength(25)
    expect(dialog.getAllByTitle(/click to select/i)).toHaveLength(1)
    unmount()
    window.history.replaceState(null, '', '/pools/p1')
    show({ ...five, squares: Array.from({ length: 25 }, (_, i) => at(i, `Person ${i}`)) })
    expect((await open(/Grid/)).queryByRole('button', { name: 'Add people' })).not.toBeInTheDocument()
  })

  it('a 10×10 keeps its 100 squares, single digits and Zoom', async () => {
    show(locked)
    const p = await open(/Grid/)
    expect(p.getAllByRole('button', { name: /click to (assign|edit)/i })).toHaveLength(100)
    expect(p.getByRole('button', { name: 'Zoom' })).toBeInTheDocument()
    expect(p.queryByText(/ · /)).not.toBeInTheDocument()
    expect((await open(/Settings/)).getByText('NFL Playoffs, 10×10 grid')).toBeInTheDocument()
  })
})
