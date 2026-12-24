import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { GridSize } from '@/lib/squares/grid-size'
import type { Moment } from '@/lib/squares/win-moments'

/** Each screen that scores, marks or fills a grid does it by the pool's own size. */

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(window.location.search) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/hooks/use-score-refresh', () => ({ useScoreRefresh: vi.fn() }))

const winners: Array<{ square_id: string; win_type: string }[]> = []
const inserted: Array<Array<{ row_index: number; col_index: number }>> = []
const { makeClient } = vi.hoisted(() => ({ makeClient: { current: (): unknown => null } }))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => makeClient.current() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => makeClient.current() }))

import { PlayoffContent } from '../playoff-content'
import { SingleGameContent } from '../single-game-content'
import { PublicRealtimeGames } from '../public-realtime-games'
import { PublicRealtimeGrid } from '../public-realtime-grid'

beforeEach(() => {
  winners.length = 0
  inserted.length = 0
  window.history.replaceState(null, '', '/pools/p1')
  const done = Promise.resolve({ data: [], error: null })
  const query: Record<string, unknown> = { then: done.then.bind(done) }
  for (const step of ['select', 'eq', 'not', 'in', 'order', 'update']) query[step] = () => query
  query.single = async () => ({ data: { scoring_mode: 'quarter', win_moments: ALL }, error: null })
  query.insert = (rows: never) => { inserted.push(rows); return done }
  const channel = { on: () => channel, subscribe: () => channel }
  makeClient.current = () => ({
    channel: () => channel, removeChannel: vi.fn(), from: () => query,
    rpc: (_: string, args: { p_winners: never }) => { winners.push(args.p_winners); return done },
  })
})

const ALL: Moment[] = ['q1', 'halftime', 'q3', 'final']
const ROWS = [7, 2, 0, 9, 4, 1, 8, 3, 6, 5]
const COLS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const grid = (size: GridSize) => Array.from({ length: size * size }, (_, i) => {
  const [r, c] = [Math.floor(i / size), i % size]
  return { id: `${r}-${c}`, row_index: r, col_index: c, participant_name: `P${r}${c}`, verified: true }
})
const game = (over = {}) => ({
  id: 'g1', game_name: 'Game 1', home_team: 'Chiefs', away_team: 'Eagles', home_score: 7, away_score: 3, halftime_home_score: null, halftime_away_score: null,
  q1_home_score: null, q1_away_score: null, q3_home_score: null, q3_away_score: null, round: 'wild_card', status: 'in_progress', pays_halftime: false, display_order: 1,
  espn_game_id: null, current_period: null, current_clock: null, game_time: '2020-01-10T00:30:00Z', included: true, ...over,
})
const manage = { header: null, step: 'playing' as const, details: null, whoRuns: null, asked: 0 }
const pool = (size: GridSize) => ({
  sqPoolId: 'sq', poolId: 'p1', publicSlug: 'office', numbersLocked: true, reverseScoring: true, rowNumbers: ROWS, colNumbers: COLS, gridSize: size,
  mode: 'full_playoff', eventType: 'nfl_playoffs', poolStatus: 'locked', squares: grid(size), games: [game()], winners: [], manage,
})
const publicPool = (size: GridSize) => ({ sqPoolId: 'sq', initialSquares: grid(size), initialGames: [game()], initialWinners: [], rowNumbers: ROWS, colNumbers: COLS, gridSize: size, reverseScoring: true })
const open = async (name: RegExp) => { await userEvent.click(screen.getByRole('tab', { name })); return within(screen.getByRole('tabpanel')) }
const liveNames = () => [...document.querySelectorAll('.animate-live-winner')].map((el) => el.textContent)

describe.each([
  // 7 to 3: 7 heads row 0 of both; 3 is column 3 of the 10×10 and column 1 of the 5×5. Reversed: row of 3, column of 7.
  { size: 10 as const, forward: '0-3', reverse: '7-7', names: ['P03', 'P77'] },
  { size: 5 as const, forward: '0-1', reverse: '3-3', names: ['P01', 'P33'] },
])('a $size-wide grid', ({ size, forward, reverse, names }) => {
  it('marks who is winning now on the commissioner\'s grid, many games', async () => {
    render(<PlayoffContent {...pool(size)} />)
    await open(/Grid/)
    expect(liveNames()).toEqual(names)
  })

  it('marks who is winning now on the commissioner\'s grid, one game', async () => {
    render(<SingleGameContent {...pool(size)} mode="single_game" scoringMode="quarter" winMoments={ALL} scoreChanges={[]} />)
    await open(/Grid/)
    expect(liveNames()).toEqual(names)
  })

  it('marks who is winning now on the public grid', () => {
    render(<PublicRealtimeGrid {...publicPool(size)} numbersLocked homeTeamLabel="Home" awayTeamLabel="Away" legendMode="full_playoff" />)
    expect(liveNames()).toEqual(names)
  })

  it.each(['nfl_playoffs', 'custom'])('names who is winning now on the public list of games (%s)', (eventType) => {
    const round = eventType === 'custom' ? 'cfb_bowl' : 'wild_card'
    render(<PublicRealtimeGames {...publicPool(size)} initialGames={[game({ round })]} initialScoreChanges={[]} scoringMode={null} winMoments={ALL} eventType={eventType} numbersLocked />)
    for (const name of names) expect(screen.getAllByText(new RegExp(name)).length).toBeGreaterThan(0)
  })

  it('names who is winning now on the commissioner\'s list of college games', async () => {
    render(<PlayoffContent {...pool(size)} eventType="custom" games={[game({ round: 'cfb_bowl' })]} />)
    const p = await open(/Games/)
    for (const name of names) expect(p.getAllByText(new RegExp(name)).length).toBeGreaterThan(0)
  })

  it.each([['nfl_playoffs', 'wild_card'], ['nfl_playoffs', 'unknown_round'], ['custom', 'cfb_bowl']])('a score typed in by hand saves its squares (%s, %s)', async (eventType, round) => {
    render(<PlayoffContent {...pool(size)} eventType={eventType} games={[game({ round })]} />)
    await userEvent.click((await open(/Games/)).getByRole('button', { name: 'Score' }))
    const dialog = within(await screen.findByRole('dialog'))
    await userEvent.click(dialog.getByRole('button', { name: 'Final' }))
    await userEvent.click(dialog.getByRole('button', { name: /^Save/ }))
    await waitFor(() => expect(winners).toHaveLength(1))
    expect(winners[0].map((w) => [w.win_type, w.square_id])).toEqual([['normal', forward], ['reverse', reverse]])
  })

  it('hands its size to the score sheet of one game', async () => {
    render(<SingleGameContent {...pool(size)} mode="single_game" scoringMode="quarter" winMoments={ALL} scoreChanges={[]} />)
    await userEvent.click((await open(/Games/)).getByRole('button', { name: 'Enter Scores' }))
    const dialog = within(await screen.findByRole('dialog'))
    const [away, home] = dialog.getAllByRole('spinbutton')
    fireEvent.change(away, { target: { value: '3' } })
    fireEvent.change(home, { target: { value: '7' } })
    await userEvent.click(dialog.getByRole('button', { name: 'Save Scores' }))
    await waitFor(() => expect(winners).toHaveLength(1))
    expect(winners[0].map((w) => [w.win_type, w.square_id])).toEqual([['q1', forward], ['q1_reverse', reverse]])
  })

  const everySquare = grid(size).map((s) => s.id)
  const filled = () => inserted[0].map((s) => `${s.row_index}-${s.col_index}`).sort()

  it.each(['many games', 'one game'])('fills only its own squares with made-up names (%s)', async (kind) => {
    const draft = { ...pool(size), numbersLocked: false, rowNumbers: null, colNumbers: null, squares: [], poolStatus: 'draft', isSuperAdmin: true }
    render(kind === 'many games' ? <PlayoffContent {...draft} /> : <SingleGameContent {...draft} mode="single_game" scoringMode="quarter" winMoments={ALL} scoreChanges={[]} />)
    await userEvent.click((await open(/Settings/)).getByRole('button', { name: /made-up names/i }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: /^Fill/ }))
    await waitFor(() => expect(inserted).toHaveLength(1))
    expect(filled()).toEqual(everySquare)
  })

  it.each(['many games', 'one game'])('Select All Available takes only its own squares (%s)', async (kind) => {
    const draft = { ...pool(size), numbersLocked: false, rowNumbers: null, colNumbers: null, squares: [], poolStatus: 'draft' }
    render(kind === 'many games' ? <PlayoffContent {...draft} /> : <SingleGameContent {...draft} mode="single_game" scoringMode="quarter" winMoments={ALL} scoreChanges={[]} />)
    await userEvent.click((await open(/Grid/)).getByRole('button', { name: 'Add people' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText(/participant name/i), { target: { value: 'Pat' } })
    await userEvent.click(dialog.getByRole('button', { name: 'Select All Available' }))
    await userEvent.click(dialog.getByRole('button', { name: new RegExp(`^Assign ${size * size} `) }))
    await waitFor(() => expect(inserted).toHaveLength(1))
    expect(filled()).toEqual(everySquare)
  })
})

describe('the public page of one game says when winners are picked', () => {
  const show = (scoringMode: string, winMoments: Moment[], over = {}) => render(
    <PublicRealtimeGames {...publicPool(10)} initialGames={[game({ round: 'single_game', home_score: null, away_score: null, status: 'scheduled', ...over })]} initialScoreChanges={[]} scoringMode={scoringMode} winMoments={winMoments} eventType="single_game" numbersLocked />
  )
  it('in words, with a box for each quarter that counts', () => {
    show('quarter', ['halftime', 'final'])
    expect(screen.getByText('Winners: halftime and the final')).toBeInTheDocument()
    expect(screen.getByTestId('moments')).toHaveTextContent('Half- - -Final- - -')
  })
  it('just the final: no row of boxes, and a game under way is not called final', () => {
    show('quarter', ['final'], { home_score: 7, away_score: 3, status: 'in_progress' })
    expect(screen.getByText('Winners: the final')).toBeInTheDocument()
    expect(screen.queryByTestId('moments')).not.toBeInTheDocument()
    expect(screen.queryByText('Final')).not.toBeInTheDocument()
    expect(screen.getByText('P03')).toBeInTheDocument()
  })
  it('every score', () => {
    show('score_change', ['final'])
    expect(screen.getByText('Winners: every score and the final')).toBeInTheDocument()
  })
  it('a pool of many games says nothing about it', () => {
    render(<PublicRealtimeGames {...publicPool(10)} initialScoreChanges={[]} scoringMode={null} winMoments={ALL} eventType="nfl_playoffs" numbersLocked />)
    expect(screen.queryByText(/^Winners:/)).not.toBeInTheDocument()
  })
})
