/**
 * The winners a multi-game squares game should have recorded, worked out from
 * its scores. One implementation for every path that saves them: manual score
 * entry, the commissioner's ESPN sync and the server-side refresh.
 */

import type { GridSize } from './grid-size'
import { findWinningSquare } from './winner-calculation'
import type { WinnerInsert } from './winners'

export interface WinnerSquare {
  id: string | null
  row_index: number
  col_index: number
  participant_name: string | null
}

export interface Score {
  home: number
  away: number
}

export interface GameWinnersInput {
  squares: WinnerSquare[]
  rowNumbers: number[]
  colNumbers: number[]
  gridSize: GridSize
  reverseScoring: boolean
  /** The halftime score, only when this game pays halftime and the half is over */
  halftime: Score | null
  /** The final score, only once the game is final */
  final: Score | null
}

export interface WinnerGrid {
  squares: WinnerSquare[]
  rowNumbers: number[]
  colNumbers: number[]
  gridSize: GridSize
  reverseScoring: boolean
}

/**
 * The winner rows one score produces: the forward square and, with reverse
 * scoring on, the reverse square as its own row. A same-digit score (7-7,
 * 20-10) is therefore TWO wins for the one square: Brandon's ruling of
 * 2026-12-05, every mode. A square nobody holds records no winner.
 */
export function winnersForScore(
  score: Score,
  grid: WinnerGrid,
  winTypes: { forward: string; reverse: string },
  payout?: number
): WinnerInsert[] {
  const winners: WinnerInsert[] = []
  const add = (winType: string, isReverse: boolean) => {
    const square = findWinningSquare(
      grid.squares,
      score.home,
      score.away,
      grid.rowNumbers,
      grid.colNumbers,
      grid.gridSize,
      isReverse
    )
    if (!square?.id) return
    winners.push({
      square_id: square.id,
      win_type: winType,
      winner_name: square.participant_name ?? 'Unclaimed',
      ...(payout === undefined ? {} : { payout }),
    })
  }
  add(winTypes.forward, false)
  if (grid.reverseScoring) add(winTypes.reverse, true)
  return winners
}

/** Halftime winners first, then final (multi-game pools: playoffs, bowl season). */
export function computeGameWinners(input: GameWinnersInput): WinnerInsert[] {
  const winners: WinnerInsert[] = []
  if (input.halftime) {
    winners.push(...winnersForScore(input.halftime, input, { forward: 'halftime', reverse: 'halftime_reverse' }))
  }
  if (input.final) {
    winners.push(...winnersForScore(input.final, input, { forward: 'normal', reverse: 'reverse' }))
  }
  return winners
}

export interface ScoredGame {
  status: string | null
  home_score: number | null
  away_score: number | null
  halftime_home_score: number | null
  halftime_away_score: number | null
  pays_halftime: boolean | null
  /** undefined on rows read before the column existed: treated as included */
  included?: boolean | null
}

/** Which of a game's scores count toward winners right now. */
export function countingScores(game: ScoredGame): { halftime: Score | null; final: Score | null } {
  if (game.included === false) return { halftime: null, final: null }
  const halftime =
    game.pays_halftime && game.halftime_home_score !== null && game.halftime_away_score !== null
      ? { home: game.halftime_home_score, away: game.halftime_away_score }
      : null
  const final =
    game.status === 'final' && game.home_score !== null && game.away_score !== null
      ? { home: game.home_score, away: game.away_score }
      : null
  return { halftime, final }
}

/**
 * True when the recorded winners already match what the scores say: the same
 * squares for the same kinds of win. Names are not compared, so a winner keeps
 * the name the square carried when it won.
 */
export function sameWinners(
  recorded: Array<{ square_id: string | null; win_type: string }>,
  expected: Array<{ square_id: string | null; win_type: string }>
): boolean {
  if (recorded.length !== expected.length) return false
  const key = (w: { square_id: string | null; win_type: string }) => `${w.win_type}|${w.square_id}`
  const have = new Set(recorded.map(key))
  return expected.every((w) => have.has(key(w)))
}

export interface WinnerLine {
  key: string
  /** "Half", "Final", "Final reverse", "Winning now" */
  label: string
  name: string
  /** A game still being played: this square wins only if the score holds */
  live: boolean
}

const LINE_LABEL: Record<string, string> = {
  halftime: 'Half',
  halftime_reverse: 'Half reverse',
  normal: 'Final',
  reverse: 'Final reverse',
}

/**
 * The names to show on a game's row, worked out from its scores: winners
 * already decided (halftime, final), plus who is winning right now while the
 * game is being played. Nothing for a left-out game or before numbers are drawn.
 */
export function winnerLines(
  game: ScoredGame,
  grid: {
    squares: WinnerSquare[]
    rowNumbers: number[] | null
    colNumbers: number[] | null
    gridSize: GridSize
    reverseScoring: boolean
  }
): WinnerLine[] {
  const { rowNumbers, colNumbers } = grid
  if (game.included === false) return []
  if (rowNumbers?.length !== 10 || colNumbers?.length !== 10) return []
  const base = { squares: grid.squares, rowNumbers, colNumbers, gridSize: grid.gridSize, reverseScoring: grid.reverseScoring }

  const lines: WinnerLine[] = computeGameWinners({ ...base, ...countingScores(game) }).map((w) => ({
    key: w.win_type,
    label: LINE_LABEL[w.win_type] ?? w.win_type,
    name: w.winner_name ?? 'Unclaimed',
    live: false,
  }))

  if (game.status === 'in_progress' && game.home_score !== null && game.away_score !== null) {
    const now = computeGameWinners({
      ...base,
      halftime: null,
      final: { home: game.home_score, away: game.away_score },
    })
    for (const w of now) {
      lines.push({
        key: `live-${w.win_type}`,
        label: w.win_type === 'reverse' ? 'Winning now, reverse' : 'Winning now',
        name: w.winner_name ?? 'Unclaimed',
        live: true,
      })
    }
  }
  return lines
}
