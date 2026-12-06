import { describe, it, expect } from 'vitest'
import { computeGameWinners, countingScores, sameWinners, type WinnerSquare } from '../game-winners'

// Identity numbers: row index = home digit, col index = away digit
const ROWS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const COLS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

function fullGrid(): WinnerSquare[] {
  const squares: WinnerSquare[] = []
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 10; c++) {
      squares.push({ id: `sq-${r}-${c}`, row_index: r, col_index: c, participant_name: `P${r}${c}` })
    }
  }
  return squares
}

const base = { squares: fullGrid(), rowNumbers: ROWS, colNumbers: COLS }

describe('computeGameWinners', () => {
  it('records nothing before the game is final', () => {
    expect(computeGameWinners({ ...base, reverseScoring: true, halftime: null, final: null })).toEqual([])
  })

  it('records the forward winner of the final score', () => {
    const winners = computeGameWinners({ ...base, reverseScoring: false, halftime: null, final: { home: 27, away: 13 } })
    expect(winners).toEqual([{ square_id: 'sq-7-3', win_type: 'normal', winner_name: 'P73' }])
  })

  it('adds the reverse winner when reverse scoring is on', () => {
    const winners = computeGameWinners({ ...base, reverseScoring: true, halftime: null, final: { home: 27, away: 13 } })
    expect(winners).toEqual([
      { square_id: 'sq-7-3', win_type: 'normal', winner_name: 'P73' },
      { square_id: 'sq-3-7', win_type: 'reverse', winner_name: 'P37' },
    ])
  })

  it('counts a same-digit score with reverse on as TWO wins for the one square', () => {
    const winners = computeGameWinners({ ...base, reverseScoring: true, halftime: null, final: { home: 17, away: 7 } })
    expect(winners).toEqual([
      { square_id: 'sq-7-7', win_type: 'normal', winner_name: 'P77' },
      { square_id: 'sq-7-7', win_type: 'reverse', winner_name: 'P77' },
    ])
  })

  it('counts a same-digit score once when reverse scoring is off', () => {
    const winners = computeGameWinners({ ...base, reverseScoring: false, halftime: null, final: { home: 17, away: 7 } })
    expect(winners).toHaveLength(1)
  })

  it('records halftime winners as soon as the half is known, before the final', () => {
    const winners = computeGameWinners({ ...base, reverseScoring: true, halftime: { home: 10, away: 3 }, final: null })
    expect(winners).toEqual([
      { square_id: 'sq-0-3', win_type: 'halftime', winner_name: 'P03' },
      { square_id: 'sq-3-0', win_type: 'halftime_reverse', winner_name: 'P30' },
    ])
  })

  it('records halftime and final together, and a same-digit half is two wins too', () => {
    const winners = computeGameWinners({ ...base, reverseScoring: true, halftime: { home: 0, away: 0 }, final: { home: 24, away: 21 } })
    expect(winners.map((w) => [w.win_type, w.square_id])).toEqual([
      ['halftime', 'sq-0-0'],
      ['halftime_reverse', 'sq-0-0'],
      ['normal', 'sq-4-1'],
      ['reverse', 'sq-1-4'],
    ])
  })

  it('uses the shuffled numbers, not the grid position', () => {
    const rows = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
    const winners = computeGameWinners({ ...base, rowNumbers: rows, reverseScoring: false, halftime: null, final: { home: 27, away: 13 } })
    // home digit 7 sits at row index 2
    expect(winners[0].square_id).toBe('sq-2-3')
  })

  it('records no winner for a square nobody holds', () => {
    const squares = fullGrid().filter((s) => s.id !== 'sq-7-3')
    const winners = computeGameWinners({ ...base, squares, reverseScoring: true, halftime: null, final: { home: 27, away: 13 } })
    expect(winners).toEqual([{ square_id: 'sq-3-7', win_type: 'reverse', winner_name: 'P37' }])
  })

  it('handles scores of 100 or more by last digit', () => {
    const winners = computeGameWinners({ ...base, reverseScoring: false, halftime: null, final: { home: 103, away: 70 } })
    expect(winners[0].square_id).toBe('sq-3-0')
  })
})

describe('countingScores', () => {
  const game = {
    status: 'final',
    home_score: 24,
    away_score: 21,
    halftime_home_score: 10,
    halftime_away_score: 7,
    pays_halftime: true,
  }

  it('counts halftime and final for a finished game that pays halftime', () => {
    expect(countingScores(game)).toEqual({ halftime: { home: 10, away: 7 }, final: { home: 24, away: 21 } })
  })

  it('ignores the halftime score when the game does not pay halftime', () => {
    expect(countingScores({ ...game, pays_halftime: false }).halftime).toBeNull()
    expect(countingScores({ ...game, pays_halftime: null }).halftime).toBeNull()
  })

  it('counts the half but not the running score while the game is live', () => {
    expect(countingScores({ ...game, status: 'in_progress' })).toEqual({ halftime: { home: 10, away: 7 }, final: null })
  })

  it('counts nothing for a game that has been left out', () => {
    expect(countingScores({ ...game, included: false })).toEqual({ halftime: null, final: null })
  })

  it('treats a row with no included value as included', () => {
    expect(countingScores({ ...game, included: undefined }).final).toEqual({ home: 24, away: 21 })
    expect(countingScores({ ...game, included: null }).final).toEqual({ home: 24, away: 21 })
  })
})

describe('sameWinners', () => {
  const expected = [
    { square_id: 'a', win_type: 'normal', winner_name: 'Ann' },
    { square_id: 'b', win_type: 'reverse', winner_name: 'Bob' },
  ]

  it('matches regardless of order', () => {
    expect(sameWinners([expected[1], expected[0]], expected)).toBe(true)
  })

  it('differs on a missing row, a different square or a different kind of win', () => {
    expect(sameWinners([expected[0]], expected)).toBe(false)
    expect(sameWinners([expected[0], { ...expected[1], square_id: 'c' }], expected)).toBe(false)
    expect(sameWinners([expected[0], { ...expected[1], win_type: 'halftime' }], expected)).toBe(false)
  })

  it('ignores names: a winner keeps the name the square had when it won', () => {
    expect(sameWinners([expected[0], { ...expected[1], winner_name: 'Rob' }], expected)).toBe(true)
  })

  it('matches two empty sets', () => {
    expect(sameWinners([], [])).toBe(true)
  })
})
