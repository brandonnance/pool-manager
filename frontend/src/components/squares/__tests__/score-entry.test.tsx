import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { GridSize } from '@/lib/squares/grid-size'
import { ScoreEntry } from '../single-game/score-entry'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

type Saved = { p_winners: Array<{ square_id: string; win_type: string; winner_name: string; payout?: number }>; p_filter_payout?: number; p_filter_win_types?: string[] }
const saves: Saved[] = []
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const done = Promise.resolve({ data: [{ id: 'g1' }], error: null })
    const chain: Record<string, unknown> = { eq: () => chain, select: () => done, then: done.then.bind(done) }
    return {
      from: () => ({ update: () => chain, insert: () => done }),
      rpc: (name: string, args: Saved) => { if (name === 'replace_sq_game_winners') saves.push(args); return done },
    }
  },
}))
beforeEach(() => { saves.length = 0; vi.spyOn(window, 'confirm').mockReturnValue(true) })

// Row pairs in a 5×5: 2 · 7, 0 · 9, 1 · 4, 3 · 8, 5 · 6. Column pairs: 0 · 1, 2 · 3, 4 · 5, 6 · 7, 8 · 9.
const ROWS = [7, 2, 0, 9, 4, 1, 8, 3, 6, 5]
const COLS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const scores = { q1_home_score: null, q1_away_score: null, halftime_home_score: null, halftime_away_score: null, q3_home_score: null, q3_away_score: null }

function show(gridSize: GridSize, scoringMode: string, last?: { home: number; away: number }) {
  const squares = Array.from({ length: gridSize * gridSize }, (_, i) => {
    const [r, c] = [Math.floor(i / gridSize), i % gridSize]
    return { id: `${r}-${c}`, row_index: r, col_index: c, participant_name: `P${r}${c}`, verified: true }
  })
  const onWinnersReplaced = vi.fn()
  render(
    <ScoreEntry
      game={{ id: 'g1', game_name: 'Game', home_team: 'Chiefs', away_team: 'Eagles', home_score: last?.home ?? null, away_score: last?.away ?? null, status: 'in_progress', ...scores } as never}
      sqPoolId="sq" scoringMode={scoringMode} reverseScoring squares={squares} rowNumbers={ROWS} colNumbers={COLS} gridSize={gridSize}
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
