import { describe, it, expect, vi } from 'vitest'
import {
  gameResult,
  eliminatedTeams,
  scorePick,
  titleTotal,
  standings,
  poolOver,
  outcome,
  type ScoreGame,
  type ScoreEntry,
} from '../scoring'

let n = 0
function g(over: Partial<ScoreGame> = {}): ScoreGame {
  n += 1
  return {
    id: `g${n}`,
    round: 'bowl',
    status: 'scheduled',
    voided: false,
    home: { id: 'H' },
    away: { id: 'A' },
    homeScore: null,
    awayScore: null,
    ...over,
  }
}
const none = new Set<string>()

describe('gameResult', () => {
  it('is null for a scheduled game', () => {
    expect(gameResult(g({ status: 'scheduled' }))).toBeNull()
  })
  it('reads a final game', () => {
    expect(gameResult(g({ status: 'final', homeScore: 31, awayScore: 24 }))).toEqual({ homeScore: 31, awayScore: 24, margin: 7, winnerId: 'H', live: false })
  })
  it('marks an in-progress game live', () => {
    expect(gameResult(g({ status: 'in_progress', homeScore: 3, awayScore: 10 }))).toMatchObject({ margin: 7, winnerId: 'A', live: true })
  })
  it('has no winner on a tie', () => {
    expect(gameResult(g({ status: 'final', homeScore: 20, awayScore: 20 }))).toMatchObject({ margin: 0, winnerId: null })
  })
  it('is null for a voided game', () => {
    expect(gameResult(g({ status: 'final', homeScore: 31, awayScore: 24, voided: true }))).toBeNull()
  })
  it('is null when a team is missing', () => {
    expect(gameResult(g({ status: 'final', homeScore: 31, awayScore: 24, away: null }))).toBeNull()
    expect(gameResult(g({ status: 'final', homeScore: 31, awayScore: 24, home: null }))).toBeNull()
  })
  it('is null when a score is null', () => {
    expect(gameResult(g({ status: 'in_progress', homeScore: null, awayScore: 3 }))).toBeNull()
  })
  it('uses a what-if on a scheduled game and marks it live', () => {
    expect(gameResult(g({ status: 'scheduled' }), { home: 10, away: 0 })).toMatchObject({ margin: 10, winnerId: 'H', live: true })
  })
  it('lets a what-if replace real scores', () => {
    expect(gameResult(g({ status: 'final', homeScore: 31, awayScore: 24 }), { home: 0, away: 3 })).toMatchObject({ homeScore: 0, awayScore: 3, winnerId: 'A', live: true })
  })
  it('still returns null for a what-if on a voided game', () => {
    expect(gameResult(g({ voided: true }), { home: 10, away: 0 })).toBeNull()
  })
})

describe('eliminatedTeams', () => {
  it('holds the losers of final playoff games only', () => {
    const games = [
      g({ round: 'r1', status: 'final', homeScore: 10, awayScore: 20 }),
      g({ round: 'qf', status: 'final', home: { id: 'Q1' }, away: { id: 'Q2' }, homeScore: 30, awayScore: 3 }),
      g({ round: 'sf', status: 'final', home: { id: 'S1' }, away: { id: 'S2' }, homeScore: 3, awayScore: 9 }),
      g({ round: 'final', status: 'final', home: { id: 'F1' }, away: { id: 'F2' }, homeScore: 9, awayScore: 3 }),
    ]
    expect([...eliminatedTeams(games)].sort()).toEqual(['F2', 'H', 'Q2', 'S1'])
  })
  it('never holds a bowl loser', () => {
    expect(eliminatedTeams([g({ round: 'bowl', status: 'final', homeScore: 10, awayScore: 20 })]).size).toBe(0)
  })
  it('ignores a live game, a voided game and a tie', () => {
    const games = [
      g({ round: 'qf', status: 'in_progress', homeScore: 10, awayScore: 20 }),
      g({ round: 'sf', status: 'final', homeScore: 10, awayScore: 20, voided: true }),
      g({ round: 'r1', status: 'final', homeScore: 10, awayScore: 10 }),
    ]
    expect(eliminatedTeams(games).size).toBe(0)
  })
})

describe('scorePick', () => {
  const bowlFinalBy7 = g({ status: 'final', homeScore: 31, awayScore: 24 })
  const bowlScheduled = g({ status: 'scheduled' })
  const bowlTie = g({ status: 'final', homeScore: 20, awayScore: 20 })
  const semiFinalBy14 = g({ round: 'sf', status: 'final', homeScore: 30, awayScore: 16 })
  const semiScheduledNoTeams = g({ round: 'sf', home: null, away: null })
  const quarterScheduledHostOnly = g({ round: 'qf', home: { id: 'HOST' }, away: null })
  const voidedFinal = g({ status: 'final', homeScore: 31, awayScore: 24, voided: true })

  it('void game: 0 and void', () => {
    expect(scorePick(voidedFinal, 'H', none)).toEqual({ points: 0, tone: 'void', dead: false })
    expect(scorePick(voidedFinal, undefined, none)).toEqual({ points: 0, tone: 'void', dead: false })
  })
  it('no pick: 0 when the game has a result, null otherwise', () => {
    expect(scorePick(bowlFinalBy7, undefined, none)).toEqual({ points: 0, tone: 'none', dead: false })
    expect(scorePick(bowlScheduled, undefined, none)).toEqual({ points: null, tone: 'none', dead: false })
  })
  it('bowl pick that is neither team counts as no pick', () => {
    expect(scorePick(bowlFinalBy7, 'X', none)).toEqual({ points: 0, tone: 'none', dead: false })
    expect(scorePick(bowlScheduled, 'X', none)).toEqual({ points: null, tone: 'none', dead: false })
  })
  it('playoff pick that is neither team is dead and loses the margin', () => {
    expect(scorePick(semiFinalBy14, 'X', none)).toEqual({ points: -14, tone: 'lose', dead: true })
  })
  it('playoff pick in the eliminated set and not in the game is dead', () => {
    expect(scorePick(semiFinalBy14, 'X', new Set(['X']))).toEqual({ points: -14, tone: 'lose', dead: true })
    expect(scorePick(semiScheduledNoTeams, 'X', new Set(['X']))).toEqual({ points: null, tone: 'out', dead: true })
  })
  it('dead pick in a tied playoff game scores 0 and still loses', () => {
    const tie = g({ round: 'qf', status: 'final', homeScore: 7, awayScore: 7 })
    expect(scorePick(tie, 'X', none)).toEqual({ points: 0, tone: 'lose', dead: true })
  })
  it('dead pick in a scheduled playoff game with both teams known is out', () => {
    expect(scorePick(g({ round: 'qf' }), 'X', none)).toEqual({ points: null, tone: 'out', dead: true })
  })
  it('eliminated team that is in the game is not dead', () => {
    expect(scorePick(semiFinalBy14, 'H', new Set(['H']))).toEqual({ points: 14, tone: 'win', dead: false })
  })
  it('playoff pick with a team still to come is pending, not dead', () => {
    expect(scorePick(quarterScheduledHostOnly, 'HOST', new Set(['X']))).toEqual({ points: null, tone: 'pending', dead: false })
    expect(scorePick(quarterScheduledHostOnly, 'Y', none)).toEqual({ points: null, tone: 'pending', dead: false })
  })
  it('no result yet: pending', () => {
    expect(scorePick(bowlScheduled, 'H', none)).toEqual({ points: null, tone: 'pending', dead: false })
  })
  it('margin 0: even', () => {
    expect(scorePick(bowlTie, 'H', none)).toEqual({ points: 0, tone: 'even', dead: false })
  })
  it('winner scores +margin, loser -margin', () => {
    expect(scorePick(bowlFinalBy7, 'H', none)).toEqual({ points: 7, tone: 'win', dead: false })
    expect(scorePick(bowlFinalBy7, 'A', none)).toEqual({ points: -7, tone: 'lose', dead: false })
  })
  it('a live game scores live', () => {
    expect(scorePick(g({ status: 'in_progress', homeScore: 3, awayScore: 10 }), 'A', none)).toEqual({ points: 7, tone: 'win', dead: false })
  })
  it('a what-if scores a scheduled game', () => {
    expect(scorePick(bowlScheduled, 'H', none, { home: 14, away: 3 })).toEqual({ points: 11, tone: 'win', dead: false })
  })
})

describe('titleTotal', () => {
  it('is both teams points once the final is final', () => {
    expect(titleTotal([g({ round: 'final', status: 'final', homeScore: 27, awayScore: 21 })])).toBe(48)
  })
  it('is null while the final is live, scheduled or voided, or absent', () => {
    expect(titleTotal([g({ round: 'final', status: 'in_progress', homeScore: 27, awayScore: 21 })])).toBeNull()
    expect(titleTotal([g({ round: 'final' })])).toBeNull()
    expect(titleTotal([g({ round: 'final', status: 'final', homeScore: 27, awayScore: 21, voided: true })])).toBeNull()
    expect(titleTotal([g()])).toBeNull()
  })
})

describe('standings', () => {
  const entry = (id: string, name: string, picks: Record<string, string>, tiebreaker = 0): ScoreEntry => ({ id, name, tiebreaker, picks })

  it('counts a live game in total but not in base, so ranks differ', () => {
    const final = g({ status: 'final', homeScore: 10, awayScore: 0 }) // margin 10
    const live = g({ status: 'in_progress', homeScore: 0, awayScore: 20 }) // margin 20 for A
    const entries = [
      entry('e1', 'One', { [final.id]: 'H', [live.id]: 'H' }), // 10 - 20 = -10 total, base 10
      entry('e2', 'Two', { [final.id]: 'A', [live.id]: 'A' }), // -10 + 20 = 10 total, base -10
    ]
    const s = standings([final, live], entries)
    expect(s.map(x => [x.entryId, x.total, x.base, x.rank, x.baseRank])).toEqual([
      ['e2', 10, -10, 1, 2],
      ['e1', -10, 10, 2, 1],
    ])
  })

  it('shares a place among equals and skips the next', () => {
    const game = g({ status: 'final', homeScore: 10, awayScore: 0 })
    const entries = Array.from({ length: 20 }, (_, i) => entry(`a${String(i).padStart(2, '0')}`, `A${i}`, { [game.id]: 'H' }))
    entries.push(entry('z', 'Z', { [game.id]: 'A' }))
    const s = standings([game], entries)
    expect(s.slice(0, 20).every(x => x.rank === 1)).toBe(true)
    expect(s[20]).toMatchObject({ entryId: 'z', rank: 21, baseRank: 21 })
  })

  it('orders entries level on points by distance from the title total once final; equal distance shares the place', () => {
    const title = g({ round: 'final', status: 'final', homeScore: 30, awayScore: 20 }) // total 50
    const entries = [
      entry('far', 'Far', { [title.id]: 'H' }, 80), // distance 30
      entry('near', 'Near', { [title.id]: 'H' }, 48), // distance 2
      entry('near2', 'Near2', { [title.id]: 'H' }, 52), // distance 2
    ]
    const s = standings([title], entries)
    expect(s.map(x => [x.entryId, x.rank])).toEqual([['near', 1], ['near2', 1], ['far', 3]])
    expect(s.map(x => x.baseRank)).toEqual([1, 1, 3])
  })

  it('ignores the tiebreaker while the title game is not final', () => {
    const title = g({ round: 'final', status: 'in_progress', homeScore: 30, awayScore: 20 })
    const entries = [
      entry('far', 'Far', { [title.id]: 'H' }, 80),
      entry('near', 'Near', { [title.id]: 'H' }, 50),
    ]
    const s = standings([title], entries)
    expect(s.map(x => [x.entryId, x.rank])).toEqual([['far', 1], ['near', 1]])
  })

  it('a what-if changes total and rank only', () => {
    const final = g({ status: 'final', homeScore: 10, awayScore: 0 })
    const open = g({ status: 'scheduled' })
    const entries = [
      entry('a', 'A', { [final.id]: 'H', [open.id]: 'H' }),
      entry('b', 'B', { [final.id]: 'H', [open.id]: 'A' }),
    ]
    const before = standings([final, open], entries)
    expect(before.map(x => [x.rank, x.baseRank])).toEqual([[1, 1], [1, 1]])
    const after = standings([final, open], entries, { [open.id]: { home: 7, away: 0 } })
    expect(after.map(x => [x.entryId, x.total, x.base, x.rank, x.baseRank])).toEqual([
      ['a', 17, 10, 1, 1],
      ['b', 3, 10, 2, 1],
    ])
  })

  it('sorts by rank, then name, then id', () => {
    const game = g({ status: 'final', homeScore: 10, awayScore: 0 })
    const entries = [
      entry('3', 'bob', { [game.id]: 'H' }),
      entry('2', 'Bob', { [game.id]: 'H' }),
      entry('1', 'Bob', { [game.id]: 'H' }),
      entry('0', 'Zed', { [game.id]: 'A' }),
      entry('4', 'Al', { [game.id]: 'H' }),
    ]
    const s = standings([game], entries)
    // all four share rank 1; then localeCompare on name ('Al' < 'bob' < 'Bob'), then id; 'Zed' lost
    expect(s.map(x => x.entryId)).toEqual(['4', '3', '1', '2', '0'])
    expect(s.map(x => x.rank)).toEqual([1, 1, 1, 1, 5])
  })

  it('compares names in one fixed locale (en), so the server and every browser order tied entries alike', () => {
    const game = g({ status: 'final', homeScore: 10, awayScore: 0 })
    const compare = vi.spyOn(String.prototype, 'localeCompare')
    try {
      standings([game], [entry('1', 'Émile', { [game.id]: 'H' }), entry('2', 'Ed', { [game.id]: 'H' }), entry('3', 'Zoë', { [game.id]: 'H' })])
      expect(compare).toHaveBeenCalled()
      for (const call of compare.mock.calls) expect(call[1]).toBe('en')
    } finally {
      compare.mockRestore()
    }
  })

  it('scores a voided game as 0 for everyone', () => {
    const v = g({ status: 'final', homeScore: 10, awayScore: 0, voided: true })
    const s = standings([v], [entry('a', 'A', { [v.id]: 'H' })])
    expect(s[0]).toMatchObject({ total: 0, base: 0, rank: 1 })
  })
})

describe('poolOver / outcome', () => {
  const fin = (over: Partial<ScoreGame> = {}) => g({ status: 'final', homeScore: 10, awayScore: 0, ...over })
  // Title game 28-20 = 48 points; H wins by 8.
  const title = (over: Partial<ScoreGame> = {}) => fin({ round: 'final', homeScore: 28, awayScore: 20, ...over })
  const e = (id: string, name: string, picks: Record<string, string>, tiebreaker = 0): ScoreEntry => ({ id, name, tiebreaker, picks })

  it('poolOver is false while any game is scheduled or in progress', () => {
    expect(poolOver([title(), g()])).toBe(false)
    expect(poolOver([title(), g({ status: 'in_progress' })])).toBe(false)
  })
  it('poolOver is false when no championship game is among the games', () => {
    expect(poolOver([fin(), fin()])).toBe(false)
  })
  it('poolOver is true when every game is final or voided, a voided championship included', () => {
    expect(poolOver([fin(), title()])).toBe(true)
    expect(poolOver([fin(), g({ round: 'final', voided: true })])).toBe(true)
  })
  it('poolOver is false, and outcome null, while the championship is final with a team missing or a score missing', () => {
    for (const t of [title({ away: null }), title({ home: null }), title({ homeScore: null }), title({ awayScore: null })]) {
      expect(poolOver([fin(), t])).toBe(false)
      expect(outcome([fin(), t], [e('a', 'A', {})])).toBeNull()
    }
  })
  it('poolOver is false while any counted game is final with no result, a bowl as well as the championship', () => {
    expect(poolOver([fin({ homeScore: null }), title()])).toBe(false)
  })
  it('poolOver is true when that championship is voided instead', () => {
    expect(poolOver([fin(), title({ away: null, voided: true })])).toBe(true)
    expect(poolOver([fin(), title({ homeScore: null, voided: true })])).toBe(true)
  })
  it('outcome is null until the pool is over, and null with no entries', () => {
    const t = title()
    expect(outcome([t, g()], [e('a', 'A', {})])).toBeNull()
    expect(outcome([t], [])).toBeNull()
  })
  it('outcome names the single entry in 1st place with its points and no tiebreak', () => {
    const t = title()
    expect(outcome([t], [e('a', 'A', { [t.id]: 'H' }), e('b', 'B', { [t.id]: 'A' })])).toEqual({ winnerIds: ['a'], points: 8, tiebreak: null })
  })
  it('outcome sets tiebreak when two entries are level on points and one is closer to the title total', () => {
    const t = title()
    const o = outcome([t], [e('a', 'A', { [t.id]: 'H' }, 60), e('b', 'B', { [t.id]: 'H' }, 51)])
    expect(o).toEqual({ winnerIds: ['b'], points: 8, tiebreak: { title: 48 } })
  })
  it('outcome names every entry level on points and equally close on the tiebreaker', () => {
    const t = title()
    const o = outcome([t], [e('a', 'A', { [t.id]: 'H' }, 45), e('b', 'B', { [t.id]: 'H' }, 51)])
    expect(o).toEqual({ winnerIds: ['a', 'b'], points: 8, tiebreak: null })
  })
  it('outcome sets tiebreak for co-winners when a third entry level on points is further away', () => {
    const t = title()
    const o = outcome([t], [e('a', 'A', { [t.id]: 'H' }, 45), e('b', 'B', { [t.id]: 'H' }, 51), e('c', 'C', { [t.id]: 'H' }, 90)])
    expect(o).toEqual({ winnerIds: ['a', 'b'], points: 8, tiebreak: { title: 48 } })
  })
  it('outcome with a voided championship is by points alone: tied entries all win, tiebreak null', () => {
    const t = g({ round: 'final', status: 'final', homeScore: 28, awayScore: 20, voided: true })
    const o = outcome([t], [e('a', 'A', { [t.id]: 'H' }, 1), e('b', 'B', { [t.id]: 'A' }, 48)].map(x => ({ ...x, picks: {} })))
    expect(o).toEqual({ winnerIds: ['a', 'b'], points: 0, tiebreak: null })
  })
})
