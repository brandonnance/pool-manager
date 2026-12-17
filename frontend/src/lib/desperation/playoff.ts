/**
 * NFL Desperation end of season — pure function (NFL_Desperation.md §12–§16).
 *
 * The season ends with `seasonWeek` (17): highest total is the champion. Everyone in
 * 10th place or better then plays `playoffWeek` (18) from zero. Both are worked out from
 * the stored week scores every time, so a corrected score corrects them.
 *
 * Everyone else may still pick the playoff week; their points count nowhere.
 */
import { rankByPoints, sumSeasonPoints, type StandingRow } from './scoring'
import type { NdWeek } from './types'

/** Finishing in this place or better, ties included, makes the playoff (§14). */
export const PLAYOFF_PLACES = 10

export interface SeasonFinish {
  /** First place after the season, shared by everyone tied for it */
  championIds: string[]
  /** Who plays the playoff, best season first */
  playoffIds: string[]
  /** null until the playoff week's last game ends */
  result: {
    rows: StandingRow[]
    /** Shared by everyone tied for first. Empty when nobody in the playoff scored. */
    winnerIds: string[]
  } | null
}

export interface FinishInput {
  seasonWeek: number
  playoffWeek: number
  weeks: Array<Pick<NdWeek, 'week_number' | 'status'>>
  /** Everyone in the standings (active entries) */
  entryIds: string[]
  scores: Array<{ entry_id: string; week_number: number; points: number; finalized: boolean }>
}

const isFinal = (weeks: FinishInput['weeks'], n: number) => weeks.find((w) => w.week_number === n)?.status === 'final'

/** Every week that counts is final, the playoff included: the commissioner can finish the pool. */
export function seasonOver({ seasonWeek, playoffWeek, weeks }: Pick<FinishInput, 'seasonWeek' | 'playoffWeek' | 'weeks'>): boolean {
  return isFinal(weeks, seasonWeek) && isFinal(weeks, playoffWeek)
}

/** Null until the season's last week is final: before that nobody has won or qualified. */
export function seasonFinish({ seasonWeek, playoffWeek, weeks, entryIds, scores }: FinishInput): SeasonFinish | null {
  if (!isFinal(weeks, seasonWeek)) return null

  const totals = sumSeasonPoints(scores, seasonWeek)
  const season = rankByPoints(entryIds.map((id) => ({ entryId: id, points: totals.get(id) ?? 0 })))
  const playoffIds = season.filter((r) => r.rank <= PLAYOFF_PLACES).map((r) => r.entryId)

  let result: SeasonFinish['result'] = null
  if (seasonOver({ seasonWeek, playoffWeek, weeks })) {
    const points = new Map(
      scores.filter((s) => s.week_number === playoffWeek && s.finalized).map((s) => [s.entry_id, s.points])
    )
    const rows = rankByPoints(playoffIds.map((id) => ({ entryId: id, points: points.get(id) ?? 0 })))
    result = { rows, winnerIds: firstPlace(rows) }
  }

  return { championIds: firstPlace(season), playoffIds, result }
}

/** Everyone in first place. Nobody when the best score is zero. */
function firstPlace(rows: StandingRow[]): string[] {
  return rows.filter((r) => r.rank === 1 && r.points > 0).map((r) => r.entryId)
}
