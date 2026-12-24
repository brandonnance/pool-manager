import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { digitIndex, headerDigits, squaresOn, toGridSize, type GridSize } from '../grid-size'
import { calculateWinningSquarePosition, findWinningSquare, liveWinningSquareIds } from '../winner-calculation'

const ROWS = [7, 2, 0, 9, 4, 1, 8, 3, 6, 5]
const COLS = [3, 8, 6, 1, 0, 5, 9, 2, 7, 4]
const PAIRS = Array.from({ length: 100 }, (_, i) => ({ home: Math.floor(i / 10), away: i % 10 }))

const gridOf = (size: GridSize) =>
  Array.from({ length: size * size }, (_, i) => ({
    id: `${Math.floor(i / size)}-${i % size}`, row_index: Math.floor(i / size), col_index: i % size, participant_name: `P${i}`,
  }))

describe('grid size', () => {
  it('reads the size the database holds, and refuses any other', () => {
    expect(toGridSize(5)).toBe(5)
    expect(toGridSize(10)).toBe(10)
    expect(() => toGridSize(7)).toThrow()
    expect(() => toGridSize(undefined as unknown as number)).toThrow()
  })

  it('counts the squares', () => {
    expect([squaresOn(5), squaresOn(10)]).toEqual([25, 100])
  })

  it('heads a row with its digit, or its two digits smaller first with a dot between', () => {
    expect(headerDigits(ROWS, 0, 10)).toBe('7')
    expect(headerDigits(ROWS, 0, 5)).toBe('2 · 7')
    expect(headerDigits(ROWS, 4, 5)).toBe('5 · 6')
  })

  it('has no row for a digit that is not drawn', () => {
    expect(digitIndex([], 3, 5)).toBe(-1)
    expect(digitIndex([], 3, 10)).toBe(-1)
  })
})

describe('the winning square', () => {
  it.each([false, true])('10×10: every digit pair is where its digits stand (reverse %s)', (reverse) => {
    for (const { home, away } of PAIRS) {
      expect(calculateWinningSquarePosition(home + 20, away + 10, ROWS, COLS, 10, reverse)).toEqual({
        rowIndex: ROWS.indexOf(reverse ? away : home), colIndex: COLS.indexOf(reverse ? home : away),
      })
    }
  })

  it.each([false, true])('5×5: every digit pair is under its own headers, four pairs to a square (reverse %s)', (reverse) => {
    const hits = new Map<string, number>()
    for (const { home, away } of PAIRS) {
      const { rowIndex, colIndex } = calculateWinningSquarePosition(home + 20, away + 10, ROWS, COLS, 5, reverse)
      expect(headerDigits(ROWS, rowIndex, 5).split(' · ')).toContain(String(reverse ? away : home))
      expect(headerDigits(COLS, colIndex, 5).split(' · ')).toContain(String(reverse ? home : away))
      hits.set(`${rowIndex}-${colIndex}`, (hits.get(`${rowIndex}-${colIndex}`) ?? 0) + 1)
    }
    expect(hits.size).toBe(25)
    expect([...hits.values()].every((n) => n === 4)).toBe(true)
  })

  it('finds the square itself, and nothing before the numbers are drawn', () => {
    // Home 27 is row "2 · 7"; away 13 is column "3 · 8"
    expect(findWinningSquare(gridOf(5), 27, 13, ROWS, COLS, 5)?.id).toBe('0-0')
    expect(findWinningSquare(gridOf(5), 27, 13, [], [], 5)).toBeUndefined()
  })
})

describe('squares winning right now', () => {
  const game = { status: 'in_progress', home_score: 24, away_score: 10 }
  const numbers = { rowNumbers: ROWS, colNumbers: COLS, gridSize: 5 as const, reverseScoring: true }

  it('marks both ways for a game in progress', () => {
    // Home 4 row 2, away 0 col 2; reversed: 0 is row 1, 4 is col 4
    expect([...liveWinningSquareIds(gridOf(5), [game], numbers)].sort()).toEqual(['1-4', '2-2'])
    expect([...liveWinningSquareIds(gridOf(5), [game], { ...numbers, reverseScoring: false })]).toEqual(['2-2'])
  })

  it('marks nothing for a game not in progress, without a score, or before the draw', () => {
    expect(liveWinningSquareIds(gridOf(5), [{ ...game, status: 'final' }], numbers).size).toBe(0)
    expect(liveWinningSquareIds(gridOf(5), [{ ...game, home_score: null }], numbers).size).toBe(0)
    expect(liveWinningSquareIds(gridOf(5), [game], { ...numbers, rowNumbers: null, colNumbers: null }).size).toBe(0)
  })
})

describe('one rule', () => {
  const src = join(__dirname, '../../..')
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
  const matching = (dirs: string[], pattern: RegExp) => dirs.flatMap((d) => files(join(src, d)))
    .filter((f) => !f.endsWith('lib/squares/grid-size.ts') && pattern.test(readFileSync(f, 'utf8')))
    .map((f) => f.slice(src.length + 1))

  it('no other file looks a score digit up in the numbers', () => {
    expect(matching([''], /(row|col)_?numbers[!?]?\.(indexOf|findIndex)\(/i)).toEqual([])
  })

  it('no squares file counts or walks a grid with a 10 or 100 of its own', () => {
    // A score's last digit (`score % 10`) is the one 10 that is not a grid's size
    expect(matching(['components/squares', 'lib/squares', 'app/view/[slug]'], /length: 100?\b|< 10\b|(?<!score) % 10\b| \/ 10\b|\b100 - |of 100 squares/i)).toEqual([])
    expect(matching(['lib', 'components', 'app'], /SQUARES_ON_GRID|of 100 squares/)).toEqual([])
  })

  it('no file hands on a size it made up: only the create-pool form starts at 10', () => {
    expect(matching([''], /\bgrid_?size(=\{|: )(5|10)\b/i)).toEqual(['components/pools/create-pool-button.tsx'])
  })
})
