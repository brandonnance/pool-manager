/**
 * One-game Squares pools: which moments of the game have a winner.
 *
 * `sq_pools.win_moments` holds the quarters picked, always with the final, and `scoring_mode` says
 * whether every score has a winner too. The two are read and written together, only through here.
 * Pools of many games do not use either: each of their games has its final, and halftime on some.
 * Design: docs/superpowers/specs/2026-12-23-squares-pick-the-moments-design.md
 */

/** In the order they come in the game */
export const MOMENTS = ['q1', 'halftime', 'q3', 'final'] as const
export type Moment = (typeof MOMENTS)[number]
export type ScoringMode = 'quarter' | 'score_change' | 'hybrid'

export const MOMENT_LABEL: Record<Moment, string> = { q1: 'Q1', halftime: 'Half', q3: 'Q3', final: 'Final' }

/** The moments that count, in game order. The final always does. */
export function winMoments(row: { scoring_mode: string | null; win_moments: readonly string[] }): Moment[] {
  if (!Array.isArray(row.win_moments)) throw new Error('sq_pools.win_moments was not read')
  // Every score and no quarters: pools made before there was a choice still have all four stored
  if (row.scoring_mode === 'score_change') return ['final']
  return MOMENTS.filter((m) => m === 'final' || row.win_moments.includes(m))
}

export const countsEveryScore = (scoringMode: string | null) => scoringMode === 'score_change' || scoringMode === 'hybrid'

export function scoringModeFor(moments: readonly Moment[], everyScore: boolean): ScoringMode {
  if (!everyScore) return 'quarter'
  return moments.some((m) => m !== 'final') ? 'hybrid' : 'score_change'
}

/** "halftime and the final", "every score, Q1 and the final" */
export function momentsInWords(moments: readonly Moment[], everyScore: boolean): string {
  const words: Record<Moment, string> = { q1: 'Q1', halftime: 'halftime', q3: 'Q3', final: 'the final' }
  const said = [...(everyScore ? ['every score'] : []), ...moments.map((m) => words[m])]
  return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : said.join('')
}

export interface QuarterScores {
  status: string | null
  q1_home_score: number | null
  q1_away_score: number | null
  halftime_home_score: number | null
  halftime_away_score: number | null
  q3_home_score: number | null
  q3_away_score: number | null
  home_score: number | null
  away_score: number | null
}

/** The two scores a game has for a moment */
export function scoreAt(game: QuarterScores, moment: Moment): { home: number | null; away: number | null } {
  switch (moment) {
    case 'q1': return { home: game.q1_home_score, away: game.q1_away_score }
    case 'halftime': return { home: game.halftime_home_score, away: game.halftime_away_score }
    case 'q3': return { home: game.q3_home_score, away: game.q3_away_score }
    case 'final': return { home: game.home_score, away: game.away_score }
  }
}

const PERIOD: Record<Moment, string> = { q1: 'End Q1', halftime: 'Halftime', q3: 'End Q3', final: 'Final' }

/** The latest score typed in, and what to call it. A final score typed while the game is on is just the score so far. */
export function latestQuarterScore(game: QuarterScores): { home: number; away: number; period: string } | null {
  for (const moment of [...MOMENTS].reverse()) {
    const { home, away } = scoreAt(game, moment)
    if (home === null || away === null) continue
    return { home, away, period: moment === 'final' && game.status !== 'final' ? '' : PERIOD[moment] }
  }
  return null
}
