import { describe, it, expect } from 'vitest'
import { computeGameWinners, countingScores, sameWinners, type WinnerSquare, winnerLines } from '../game-winners'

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

const base = { squares: fullGrid(), rowNumbers: ROWS, colNumbers: COLS, gridSize: 10 as const }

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

describe('winnerLines: the names shown on a game row', () => {
  // Square at (row r, col c) is held by "r-c"; numbers are the identity, so the
  // home digit picks the row and the away digit picks the column.
  const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
  const squares = digits.flatMap((r) =>
    digits.map((c) => ({ id: `sq-${r}-${c}`, row_index: r, col_index: c, participant_name: `${r}-${c}` }))
  )
  const grid = { squares, rowNumbers: digits, colNumbers: digits, gridSize: 10 as const, reverseScoring: false }
  const game = {
    status: 'scheduled' as string | null,
    home_score: null as number | null,
    away_score: null as number | null,
    halftime_home_score: null as number | null,
    halftime_away_score: null as number | null,
    pays_halftime: false as boolean | null,
  }

  it('shows nothing for a game that has not started', () => {
    expect(winnerLines(game, grid)).toEqual([])
  })

  it('shows the final winner once the game is final', () => {
    const lines = winnerLines({ ...game, status: 'final', home_score: 27, away_score: 13 }, grid)
    expect(lines).toEqual([{ key: 'normal', label: 'Final', name: '7-3', live: false }])
  })

  it('adds the reverse winner when the pool has reverse scoring', () => {
    const lines = winnerLines(
      { ...game, status: 'final', home_score: 27, away_score: 13 },
      { ...grid, reverseScoring: true }
    )
    expect(lines.map((l) => [l.label, l.name])).toEqual([
      ['Final', '7-3'],
      ['Final reverse', '3-7'],
    ])
  })

  it('lists a same-digit final twice with reverse scoring on: two wins', () => {
    const lines = winnerLines(
      { ...game, status: 'final', home_score: 17, away_score: 7 },
      { ...grid, reverseScoring: true }
    )
    expect(lines.map((l) => l.name)).toEqual(['7-7', '7-7'])
  })

  it('shows the halftime winner only on a game that pays halftime', () => {
    const scored = { ...game, status: 'final', home_score: 27, away_score: 13, halftime_home_score: 10, halftime_away_score: 6 }
    expect(winnerLines(scored, grid).map((l) => l.label)).toEqual(['Final'])
    expect(winnerLines({ ...scored, pays_halftime: true }, grid).map((l) => [l.label, l.name])).toEqual([
      ['Half', '0-6'],
      ['Final', '7-3'],
    ])
  })

  it('marks who is winning right now while a game is being played', () => {
    const lines = winnerLines({ ...game, status: 'in_progress', home_score: 14, away_score: 3 }, grid)
    expect(lines).toEqual([{ key: 'live-normal', label: 'Winning now', name: '4-3', live: true }])
  })

  it('keeps the halftime winner next to the live one in the second half', () => {
    const lines = winnerLines(
      { ...game, status: 'in_progress', pays_halftime: true, home_score: 14, away_score: 3, halftime_home_score: 7, halftime_away_score: 3 },
      grid
    )
    expect(lines.map((l) => [l.label, l.live])).toEqual([
      ['Half', false],
      ['Winning now', true],
    ])
  })

  it('shows nothing for a game the commissioner left out', () => {
    expect(winnerLines({ ...game, status: 'final', home_score: 27, away_score: 13, included: false }, grid)).toEqual([])
  })

  it('shows nothing until the numbers are drawn', () => {
    expect(
      winnerLines({ ...game, status: 'final', home_score: 27, away_score: 13 }, { ...grid, rowNumbers: null, colNumbers: null })
    ).toEqual([])
  })
})

const FIVE = Array.from({ length: 25 }, (_, i) => ({ id: `five-${Math.floor(i / 5)}-${i % 5}`, row_index: Math.floor(i / 5), col_index: i % 5, participant_name: `F${i}` }))

describe('a 5×5 grid', () => {
  // Numbers in order, so row and column 0 hold 0 and 1, and so on
  const five = { squares: FIVE, rowNumbers: ROWS, colNumbers: COLS, gridSize: 5 as const, reverseScoring: true }

  it('settles halftime and final on the squares whose digits came up', () => {
    const winners = computeGameWinners({ ...five, halftime: { home: 10, away: 3 }, final: { home: 27, away: 13 } })
    expect(winners.map((w) => [w.win_type, w.square_id])).toEqual([
      ['halftime', 'five-0-1'], ['halftime_reverse', 'five-1-0'], ['normal', 'five-3-1'], ['reverse', 'five-1-3'],
    ])
  })

  it('6 and 7 share a row, so 27 to 6 wins both ways on one square', () => {
    const winners = computeGameWinners({ ...five, halftime: null, final: { home: 27, away: 6 } })
    expect(winners.map((w) => [w.win_type, w.square_id])).toEqual([['normal', 'five-3-3'], ['reverse', 'five-3-3']])
  })

  it('names who is winning now', () => {
    const live = { status: 'in_progress', home_score: 27, away_score: 13, halftime_home_score: null, halftime_away_score: null, pays_halftime: false }
    expect(winnerLines(live, five).map((l) => l.name)).toEqual(['F16', 'F8'])
  })
})
