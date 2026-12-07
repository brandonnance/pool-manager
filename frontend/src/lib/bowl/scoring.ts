// Bowl Buster scoring: the one place a point value, a total, a rank or an eliminated team is
// worked out. Pure (no I/O); the server, the browser and the tests all import it. A right pick
// scores +margin of victory, a wrong one -margin, a tie 0.
import type { Round } from './bracket'

export interface ScoreGame {
  id: string
  round: Round
  status: 'scheduled' | 'in_progress' | 'final'
  voided: boolean
  home: { id: string } | null
  away: { id: string } | null
  homeScore: number | null
  awayScore: number | null
}

/** Scores to pretend for a game (a what-if). */
export interface Hypo {
  home: number
  away: number
}

export interface GameResult {
  homeScore: number
  awayScore: number
  margin: number
  winnerId: string | null
  live: boolean
}

/**
 * The result of a game, or null when it is voided, has a team missing, is scheduled (and no
 * `hypo`) or has a null score. With `hypo` its scores are used and `live` is true.
 */
export function gameResult(g: ScoreGame, hypo?: Hypo): GameResult | null {
  if (g.voided || !g.home || !g.away) return null
  let homeScore: number
  let awayScore: number
  let live: boolean
  if (hypo) {
    homeScore = hypo.home
    awayScore = hypo.away
    live = true
  } else {
    if (g.status === 'scheduled' || g.homeScore === null || g.awayScore === null) return null
    homeScore = g.homeScore
    awayScore = g.awayScore
    live = g.status !== 'final'
  }
  const winnerId = homeScore > awayScore ? g.home.id : awayScore > homeScore ? g.away.id : null
  return { homeScore, awayScore, margin: Math.abs(homeScore - awayScore), winnerId, live }
}

/** Losers of final, non-voided playoff games. */
export function eliminatedTeams(games: ScoreGame[]): Set<string> {
  const out = new Set<string>()
  for (const g of games) {
    if (g.round === 'bowl' || g.status !== 'final') continue
    const r = gameResult(g)
    if (!r || !r.winnerId) continue
    out.add(r.winnerId === g.home!.id ? g.away!.id : g.home!.id)
  }
  return out
}

export type PickTone = 'win' | 'lose' | 'even' | 'pending' | 'out' | 'none' | 'void'
export interface PickScore {
  points: number | null
  tone: PickTone
  dead: boolean
}

export function scorePick(g: ScoreGame, pick: string | undefined, eliminated: ReadonlySet<string>, hypo?: Hypo): PickScore {
  if (g.voided) return { points: 0, tone: 'void', dead: false }
  const result = gameResult(g, hypo)
  const noPick: PickScore = { points: result ? 0 : null, tone: 'none', dead: false }
  if (!pick) return noPick
  const bothKnown = !!g.home && !!g.away
  const inGame = pick === g.home?.id || pick === g.away?.id
  if (g.round === 'bowl') {
    if (bothKnown && !inGame) return noPick
  } else if ((bothKnown && !inGame) || (eliminated.has(pick) && !inGame)) {
    return result ? { points: result.margin === 0 ? 0 : -result.margin, tone: 'lose', dead: true } : { points: null, tone: 'out', dead: true }
  }
  if (!result) return { points: null, tone: 'pending', dead: false }
  if (result.margin === 0) return { points: 0, tone: 'even', dead: false }
  if (pick === result.winnerId) return { points: result.margin, tone: 'win', dead: false }
  return { points: -result.margin, tone: 'lose', dead: false }
}

export interface ScoreEntry {
  id: string
  name: string
  tiebreaker: number
  picks: Record<string, string> // game id -> team id
}

export interface Standing {
  entryId: string
  total: number
  base: number
  rank: number
  baseRank: number
}

/** Both teams' points in the final-round game once it is final and not voided; else null. */
export function titleTotal(games: ScoreGame[]): number | null {
  for (const g of games) {
    if (g.round !== 'final' || g.status !== 'final') continue
    const r = gameResult(g)
    if (r) return r.homeScore + r.awayScore
  }
  return null
}

/** Places for a list already sorted best-first: equal keys share a place and the next skips. */
function placesOf<T>(sorted: T[], same: (a: T, b: T) => boolean): number[] {
  const places: number[] = []
  sorted.forEach((item, i) => {
    places.push(i > 0 && same(sorted[i - 1], item) ? places[i - 1] : i + 1)
  })
  return places
}

/**
 * One row per entry, sorted by rank, then name (localeCompare in 'en', so the server and every
 * browser agree), then id. `total` sums every game with a result; `base` only the results that
 * are not live. `hypo` (game id -> scores to pretend) moves `total` and `rank` only. Once the
 * title game is final, entries level on points are ordered by how close their tiebreaker is to
 * the title game's total points.
 */
export function standings(games: ScoreGame[], entries: ScoreEntry[], hypo: Record<string, Hypo> = {}): Standing[] {
  const eliminated = eliminatedTeams(games)
  const title = titleTotal(games)
  const rows = entries.map(e => {
    let total = 0
    let base = 0
    for (const g of games) {
      const pick = e.picks[g.id]
      const r = gameResult(g, hypo[g.id])
      if (!r) continue
      const p = scorePick(g, pick, eliminated, hypo[g.id]).points ?? 0
      total += p
      if (!r.live) base += p
    }
    return { e, total, base, dist: title === null ? 0 : Math.abs(e.tiebreaker - title) }
  })
  const byTotal = [...rows].sort((a, b) => b.total - a.total || a.dist - b.dist)
  const rankOf = new Map<string, number>()
  placesOf(byTotal, (a, b) => a.total === b.total && a.dist === b.dist).forEach((p, i) => rankOf.set(byTotal[i].e.id, p))
  const byBase = [...rows].sort((a, b) => b.base - a.base || a.dist - b.dist)
  const baseRankOf = new Map<string, number>()
  placesOf(byBase, (a, b) => a.base === b.base && a.dist === b.dist).forEach((p, i) => baseRankOf.set(byBase[i].e.id, p))
  return rows
    .sort((a, b) => rankOf.get(a.e.id)! - rankOf.get(b.e.id)! || a.e.name.localeCompare(b.e.name, 'en') || (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0))
    .map(r => ({ entryId: r.e.id, total: r.total, base: r.base, rank: rankOf.get(r.e.id)!, baseRank: baseRankOf.get(r.e.id)! }))
}

/**
 * A game with nothing left to settle: voided, or final with a result. A final game with a team
 * missing or a score missing has no result, so it is not done (it would score 0 for everyone).
 */
export function gameDone(g: ScoreGame): boolean {
  return g.voided || (g.status === 'final' && gameResult(g) !== null)
}

/** True when a championship game is among `games` and every game is done (`gameDone`). Pass only games that count. */
export function poolOver(games: ScoreGame[]): boolean {
  return games.some(g => g.round === 'final') && games.every(gameDone)
}

export interface Outcome {
  /** Every entry in 1st place, in standings order. */
  winnerIds: string[]
  /** Their total. */
  points: number
  /** Set when the tiebreaker separated the winner(s) from another entry level on points. */
  tiebreak: { title: number } | null
}

/** null until `poolOver(games)`, and with no entries. */
export function outcome(games: ScoreGame[], entries: ScoreEntry[]): Outcome | null {
  if (!poolOver(games) || entries.length === 0) return null
  const rows = standings(games, entries)
  const winners = rows.filter(r => r.rank === 1)
  if (winners.length === 0) return null
  const points = winners[0].total
  const title = titleTotal(games)
  const separated = title !== null && rows.some(r => r.rank !== 1 && r.total === points)
  return { winnerIds: winners.map(r => r.entryId), points, tiebreak: separated ? { title } : null }
}
