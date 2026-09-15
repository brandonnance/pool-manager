/**
 * NFL Desperation season history — pure functions.
 *
 * Builds the per-week "strip" a player sees in Standings: one cell for every
 * week up to and including the current one. Finished weeks come from the
 * stored nd_week_scores rows; weeks still being played come from a live
 * scoreWeek() result. Each cell is gated by the same rule as the board:
 * hidden from other players until that week's Sunday-noon lock.
 */
import type { NdWeek, WeekScore, WeekResult, WeekCell } from './types'
import { isWeekLocked } from './visibility'
import { summarizeWeekScore, triangular } from './scoring'

export type { WeekResult, WeekCell } from './types'

/** The columns of nd_week_scores the strip needs. */
export interface StoredWeekScore {
  entry_id: string
  week_number: number
  points: number
  correct_picks: number
  qualifying_picks: number
  picks_made: number
  is_perfect: boolean
  finalized: boolean
}

const NO_PICKS: WeekResult = { state: 'no_picks', right: 0, counted: 0, points: 0, pointsLabel: 'pts' }

/** Weeks that belong in the strip: everything up to and including `current`, oldest first. */
export function stripWeeks(weeks: NdWeek[], current: NdWeek | null): NdWeek[] {
  if (!current) return []
  return weeks
    .filter((w) => w.week_number <= current.week_number)
    .sort((a, b) => a.week_number - b.week_number)
}

/** Summarize a stored nd_week_scores row. Exact for finished weeks; an upper bound while undecided. */
export function summarizeStoredWeek(row: StoredWeekScore): WeekResult {
  if (row.picks_made === 0) return NO_PICKS
  if (row.correct_picks < row.qualifying_picks) {
    return { state: 'busted', right: row.correct_picks, counted: row.qualifying_picks, points: 0, pointsLabel: 'pts' }
  }
  if (row.is_perfect || row.finalized) {
    return { state: 'perfect', right: row.correct_picks, counted: row.qualifying_picks, points: row.points, pointsLabel: 'pts' }
  }
  // Undecided and nothing wrong yet. Voided picks aren't stored, so treat every
  // remaining pick as still live — the max if they all land.
  return { state: 'alive', right: row.correct_picks, counted: row.picks_made, points: triangular(row.picks_made), pointsLabel: 'max' }
}

/** Collapse a live WeekScore to the strip's display shape. */
export function resultFromScore(score: WeekScore): WeekResult {
  const s = summarizeWeekScore(score)
  return { state: s.state, right: s.right, counted: s.counted, points: s.points, pointsLabel: s.pointsLabel }
}

export interface WeekCellsInput {
  /** Strip weeks, oldest first (see stripWeeks) */
  weeks: NdWeek[]
  /** Stored rows for this entry, by week number */
  stored: Map<number, StoredWeekScore>
  /** Live scores for this entry, by week number — wins over `stored` */
  live: Map<number, WeekScore>
  isMe: boolean
  now: Date
}

/**
 * One cell per strip week for a single entry. A week is visible to its owner
 * always, and to everyone else from its lock onward; otherwise `result` is null.
 */
export function weekCellsForEntry({ weeks, stored, live, isMe, now }: WeekCellsInput): WeekCell[] {
  return weeks.map((w) => {
    const visible = isMe || isWeekLocked(w, now)
    const final = w.status === 'final'
    if (!visible) return { week_number: w.week_number, final, result: null }

    const liveScore = live.get(w.week_number)
    const row = stored.get(w.week_number)
    const result = liveScore ? resultFromScore(liveScore) : row ? summarizeStoredWeek(row) : NO_PICKS
    return { week_number: w.week_number, final, result }
  })
}
