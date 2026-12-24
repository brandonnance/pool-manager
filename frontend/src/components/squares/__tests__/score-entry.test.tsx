import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { GridSize } from '@/lib/squares/grid-size'
import { winMoments as readMoments, type Moment } from '@/lib/squares/win-moments'
import { ScoreEntry } from '../single-game/score-entry'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
/** What the pool's rule is in the database when a sheet saves */
let savedRule: { data: unknown; error: { message: string } | null }

const rpcs: string[] = []
const updates: Array<Record<string, unknown>> = []
type Saved = { p_winners: Array<{ square_id: string; win_type: string; winner_name: string; payout?: number }>; p_filter_payout?: number; p_filter_win_types?: string[] }
const saves: Saved[] = []
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const done = Promise.resolve({ data: [{ id: 'g1' }], error: null })
    const chain: Record<string, unknown> = { eq: () => chain, select: () => done, then: done.then.bind(done) }
    return {
      from: () => ({ select: () => ({ eq: () => ({ single: async () => savedRule }) }), update: (values: Record<string, unknown>) => { updates.push(values); return chain }, insert: () => done }),
      rpc: (name: string, args: Saved) => { rpcs.push(name); if (name === 'replace_sq_game_winners') saves.push(args); return done },
    }
  },
}))
beforeEach(() => { saves.length = 0; updates.length = 0; rpcs.length = 0; refresh.mockClear(); vi.spyOn(window, 'confirm').mockReturnValue(true) })

// Row pairs in a 5×5: 2 · 7, 0 · 9, 1 · 4, 3 · 8, 5 · 6. Column pairs: 0 · 1, 2 · 3, 4 · 5, 6 · 7, 8 · 9.
const ROWS = [7, 2, 0, 9, 4, 1, 8, 3, 6, 5]
const COLS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const scores = { q1_home_score: null, q1_away_score: null, halftime_home_score: null, halftime_away_score: null, q3_home_score: null, q3_away_score: null }

const ALL: Moment[] = ['q1', 'halftime', 'q3', 'final']

function show(gridSize: GridSize, scoringMode: string, last?: { home: number; away: number }, picked = ALL) {
  // As the page works it out: an every-score pool has only its final, whatever is stored
  const winMoments = readMoments({ scoring_mode: scoringMode, win_moments: picked })
  const squares = Array.from({ length: gridSize * gridSize }, (_, i) => {
    const [r, c] = [Math.floor(i / gridSize), i % gridSize]
    return { id: `${r}-${c}`, row_index: r, col_index: c, participant_name: `P${r}${c}`, verified: true }
  })
  const onWinnersReplaced = vi.fn()
  savedRule = { data: { scoring_mode: scoringMode, win_moments: picked }, error: null }
  render(
    <ScoreEntry
      game={{ id: 'g1', game_name: 'Game', home_team: 'Chiefs', away_team: 'Eagles', home_score: last?.home ?? null, away_score: last?.away ?? null, status: 'in_progress', ...scores } as never}
      sqPoolId="sq" scoringMode={scoringMode} winMoments={winMoments} reverseScoring squares={squares} rowNumbers={ROWS} colNumbers={COLS} gridSize={gridSize}
      scoreChanges={last ? [{ id: 'c1', sq_game_id: 'g1', home_score: last.home, away_score: last.away, change_order: 1, quarter_marker: null }] : []}
      onWinnersCreated={vi.fn()} onWinnersReplaced={onWinnersReplaced} onGameScoreUpdated={vi.fn()} onScoreChangeCreated={vi.fn()} onScoreChangeUpdated={vi.fn()}
    />
  )
  return { onWinnersReplaced }
}
const won = () => saves.at(-1)?.p_winners.map((w) => [w.win_type, w.square_id, w.winner_name])
const openSheet = () => userEvent.click(screen.getByRole('button', { name: 'Enter Scores' }))

describe.each([
  // 7 to 3: 7 heads row 0 of both; 3 is column 3 of the 10×10 and column 1 of the 5×5. Reversed: row of 3, column of 7.
  { size: 10 as const, forward: '0-3', reverse: '7-7' },
  { size: 5 as const, forward: '0-1', reverse: '3-3' },
])('the score sheet of one game on a $size-wide grid', ({ size, forward, reverse }) => {
  const names = [`P${forward.replace('-', '')}`, `P${reverse.replace('-', '')}`]

  it('marking each quarter in turn names the squares of the score', async () => {
    const { onWinnersReplaced } = show(size, 'hybrid', { home: 7, away: 3 })
    await openSheet()
    for (const [n, [label, quarter]] of [['Q1', 'q1'], ['Half', 'halftime'], ['Q3', 'q3'], ['Final', 'final']].entries()) {
      await userEvent.click(screen.getByRole('button', { name: label }))
      await waitFor(() => expect(onWinnersReplaced).toHaveBeenCalledTimes(n + 1))
      expect(won()).toEqual([[`hybrid_${quarter}`, forward, names[0]], [`hybrid_${quarter}_reverse`, reverse, names[1]]])
      expect(saves[n]).toMatchObject({ p_filter_payout: 1, p_filter_win_types: ['score_change', 'score_change_reverse'] })
      expect(onWinnersReplaced.mock.calls[n][1]).toMatchObject([{ square_id: forward, payout: 1 }, { square_id: reverse, payout: 1 }])
    }
  })

  it('every score saves its squares', async () => {
    show(size, 'score_change', { home: 0, away: 3 })
    await openSheet()
    const [, home] = screen.getAllByRole('spinbutton')
    fireEvent.change(home, { target: { value: '7' } })
    await userEvent.click(screen.getByRole('button', { name: 'Add Score Change' }))
    await waitFor(() => expect(saves).toHaveLength(1))
    expect(won()).toEqual([['score_change', forward, names[0]], ['score_change_reverse', reverse, names[1]]])
  })

  it('quarter scoring saves the squares of each quarter', async () => {
    show(size, 'quarter')
    await openSheet()
    const boxes = screen.getAllByRole('spinbutton')
    for (const [i, value] of [3, 7, 3, 7, 13, 17, 13, 27].entries()) fireEvent.change(boxes[i], { target: { value: String(value) } })
    await userEvent.click(screen.getByRole('button', { name: 'Final' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save Scores' }))
    await waitFor(() => expect(saves).toHaveLength(1))
    expect(won()).toEqual(['q1', 'halftime', 'q3', 'score_change_final'].flatMap((t) => [[t, forward, names[0]], [`${t}_reverse`, reverse, names[1]]]))
  })
})

describe('the score sheet asks only for the moments that count', () => {
  it('just the final: one score, one winner each way', async () => {
    show(10, 'quarter', undefined, ['final'])
    await openSheet()
    for (const label of ['End of Q1', 'Halftime', 'End of Q3']) expect(screen.queryByText(label)).not.toBeInTheDocument()
    const boxes = screen.getAllByRole('spinbutton')
    expect(boxes).toHaveLength(2)
    fireEvent.change(boxes[0], { target: { value: '3' } })
    fireEvent.change(boxes[1], { target: { value: '7' } })
    await userEvent.click(screen.getByRole('button', { name: 'Final' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save Scores' }))
    await waitFor(() => expect(saves).toHaveLength(1))
    expect(won()).toEqual([['score_change_final', '0-3', 'P03'], ['score_change_final_reverse', '7-7', 'P77']])
    expect(updates[0]).toEqual({ status: 'final', home_score: 7, away_score: 3 })
  })

  it('the final score typed while the game is on names nobody yet', async () => {
    show(10, 'quarter', undefined, ['final'])
    await openSheet()
    const boxes = screen.getAllByRole('spinbutton')
    fireEvent.change(boxes[0], { target: { value: '3' } })
    fireEvent.change(boxes[1], { target: { value: '7' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save Scores' }))
    await waitFor(() => expect(saves).toHaveLength(1))
    expect(won()).toEqual([])
  })

  it('half and final: two scores, and halftime still cannot be more than the final', async () => {
    show(5, 'quarter', undefined, ['halftime', 'final'])
    await openSheet()
    const boxes = screen.getAllByRole('spinbutton')
    expect(boxes).toHaveLength(4)
    for (const [i, value] of [13, 7, 3, 17].entries()) fireEvent.change(boxes[i], { target: { value: String(value) } })
    await userEvent.click(screen.getByRole('button', { name: 'Final' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save Scores' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(saves).toHaveLength(0)
    fireEvent.change(boxes[2], { target: { value: '23' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save Scores' }))
    await waitFor(() => expect(saves).toHaveLength(1))
    expect(saves[0].p_winners.map((w) => w.win_type)).toEqual(['halftime', 'halftime_reverse', 'score_change_final', 'score_change_final_reverse'])
  })

  it('will not mark a game final with no final score: it would end with no winner', async () => {
    show(10, 'quarter')
    await openSheet()
    await userEvent.click(screen.getByRole('button', { name: 'Final' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save Scores' }))
    expect(await screen.findByText('Type the final score before marking the game final.')).toBeInTheDocument()
    expect(updates).toEqual([])
  })

  it('every score with half and final: only those two buttons, in order', async () => {
    const { onWinnersReplaced } = show(10, 'hybrid', { home: 7, away: 3 }, ['halftime', 'final'])
    await openSheet()
    expect(screen.queryByRole('button', { name: 'Q1' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Q3' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Final' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Half' }))
    await waitFor(() => expect(onWinnersReplaced).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Final' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'Final' }))
    await waitFor(() => expect(onWinnersReplaced).toHaveBeenCalledTimes(2))
    expect(won()?.map((w) => w[0])).toEqual(['hybrid_final', 'hybrid_final_reverse'])
  })
})

describe('a sheet left open while the rule changed on another device saves nothing', () => {
  const CHANGED = 'When winners are picked has changed since this page was opened. Close this window and open it again.'
  const nothingSaved = () => { expect(updates).toEqual([]); expect(rpcs).toEqual([]); expect(refresh).toHaveBeenCalled() }

  it('typed quarters', async () => {
    show(10, 'quarter')
    await openSheet()
    savedRule = { data: { scoring_mode: 'quarter', win_moments: ['halftime', 'final'] }, error: null }
    const boxes = screen.getAllByRole('spinbutton')
    fireEvent.change(boxes[0], { target: { value: '3' } })
    fireEvent.change(boxes[1], { target: { value: '7' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save Scores' }))
    expect(await screen.findByText(CHANGED)).toBeInTheDocument()
    nothingSaved()
  })
  it.each([
    ['a score', 'score_change', 'Add Score Change'],
    ['a quarter', 'hybrid', 'Q1'],
    ['the end of the game', 'score_change', 'Mark Game Final'],
  ])('%s', async (_, mode, button) => {
    show(10, mode, { home: 0, away: 3 })
    await openSheet()
    savedRule = { data: { scoring_mode: 'quarter', win_moments: ['final'] }, error: null }
    if (button === 'Add Score Change') fireEvent.change(screen.getAllByRole('spinbutton')[1], { target: { value: '7' } })
    await userEvent.click(screen.getByRole('button', { name: button }))
    expect(await screen.findByText(CHANGED)).toBeInTheDocument()
    nothingSaved()
  })
  it('a rule that cannot be read saves nothing either, and says so', async () => {
    show(10, 'score_change', { home: 0, away: 3 })
    await openSheet()
    savedRule = { data: null, error: { message: 'offline' } }
    await userEvent.click(screen.getByRole('button', { name: 'Mark Game Final' }))
    expect(await screen.findByText('Nothing was saved (offline). Try again.')).toBeInTheDocument()
    expect(updates).toEqual([])
  })
})
