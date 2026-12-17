import { describe, it, expect } from 'vitest'
import type { Board, BoardGame } from '../board'
import {
  signed, plain, ordinal, liveGames, nextGames, gameCounts, boardColumns, pickSplit, chipFor,
  movement, focusLines, matchEntries, gameStatusText, gameTitle, pollDelayMs, stackChips, winnerLines, type BoardColumn,
} from '../board-view'
import { eliminatedTeams, standings, type ScoreEntry, type Standing } from '../scoring'

// The viewer's zone in these tests
const CT = 'America/Chicago'


const team = (id: string) => ({ id, abbr: id, name: `Team ${id}`, rank: null, logo: null })
let n = 0
function bg(over: Partial<BoardGame> = {}): BoardGame {
  n += 1
  return {
    id: `g${n}`, round: 'bowl', status: 'scheduled', voided: false,
    home: team('H'), away: team('A'), homeScore: null, awayScore: null,
    slot: null, name: `Bowl ${n}`, kickoffAt: '2026-12-20T18:00:00Z', kickoffTbd: false,
    period: null, clock: null, voidReason: null, ...over,
  }
}
const teams: Board['teams'] = Object.fromEntries(['H', 'A', 'X', 'Y'].map(id => [id, { abbr: id, name: `Team ${id}` }]))
const none = new Set<string>()
const entry = (id: string, name: string, picks: Record<string, string>, tiebreaker = 50): ScoreEntry => ({ id, name, tiebreaker, picks })
const boardOf = (games: BoardGame[], entries: ScoreEntry[]): Board => ({
  poolName: 'P', slug: 's', seasonYear: 2026, lockAt: '2026-12-10T00:00:00Z', syncedAt: null, games, teams, entries,
})

describe('number wording', () => {
  it('signed uses a real minus', () => {
    expect(signed(-3)).toBe('−3'); expect(signed(7)).toBe('+7'); expect(signed(0)).toBe('0')
  })
  it('plain', () => {
    expect(plain(-3)).toBe('−3'); expect(plain(7)).toBe('7')
  })
  it('ordinal', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th'])
  })
})

const NOW = new Date('2026-12-20T12:00:00Z')

describe('liveGames / nextGames / gameCounts', () => {
  const games = [
    bg({ status: 'final' }),
    bg({ status: 'in_progress' }),
    bg({ status: 'in_progress', voided: true }),
    bg({ status: 'scheduled', home: null }),
    bg({ status: 'scheduled', id: 'next1' }),
    bg({ status: 'scheduled', id: 'next2' }),
    bg({ status: 'scheduled', voided: true }),
  ]
  it('liveGames skips voided', () => expect(liveGames(games)).toHaveLength(1))
  it('nextGames needs both teams, skips voided, keeps order and limits', () => {
    expect(nextGames(games, 5, NOW).map(g => g.id)).toEqual(['next1', 'next2'])
    expect(nextGames(games, 1, NOW).map(g => g.id)).toEqual(['next1'])
  })
  it('gameCounts leaves voided out of all three', () => {
    expect(gameCounts(games)).toEqual({ final: 1, live: 1, total: 5 })
  })
})

describe('a bowl that never played', () => {
  const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()
  it('nextGames skips a scheduled game that kicked off more than 8 hours ago and keeps one 7 hours ago', () => {
    const stale = bg({ kickoffAt: hoursAgo(9) }); const recent = bg({ kickoffAt: hoursAgo(7) }); const tbd = bg({ kickoffAt: null, kickoffTbd: true })
    expect(nextGames([stale, recent, tbd], 5, NOW).map(g => g.id)).toEqual([recent.id, tbd.id])
  })
  it('boardColumns never shows a game as next once it is 8 hours past its kickoff', () => {
    const stale = bg({ kickoffAt: hoursAgo(9) })
    expect(boardColumns([stale], null, NOW)).toEqual([])
    const later = bg({ kickoffAt: hoursAgo(-5) })
    expect(boardColumns([stale, later], null, NOW)).toEqual([{ game: later, wide: false }])
  })
})

describe('winnerLines', () => {
  const es = [{ id: 'a', name: 'Aunt Jo', tiebreaker: 51 }, { id: 'b', name: 'Bo', tiebreaker: 45 }, { id: 'c', name: 'Cy', tiebreaker: 60 }]
  it('one winner: no detail', () => {
    expect(winnerLines({ winnerIds: ['a'], points: 42, tiebreak: null }, es)).toEqual({ headline: 'Winner: Aunt Jo · 42 points', detail: null })
  })
  it('uses the real minus sign for a negative total', () => {
    expect(winnerLines({ winnerIds: ['a'], points: -3, tiebreak: null }, es).headline).toBe('Winner: Aunt Jo · −3 points')
  })
  it('two and three winners join the names with "and"', () => {
    expect(winnerLines({ winnerIds: ['a', 'b'], points: 5, tiebreak: null }, es).headline).toBe('Winners: Aunt Jo and Bo · 5 points')
    expect(winnerLines({ winnerIds: ['a', 'b', 'c'], points: 5, tiebreak: null }, es).headline).toBe('Winners: Aunt Jo, Bo and Cy · 5 points')
  })
  it('one winner on the tiebreaker', () => {
    expect(winnerLines({ winnerIds: ['a'], points: 42, tiebreak: { title: 48 } }, es).detail).toBe('On the tiebreaker: guessed 51, the game had 48.')
  })
  it('several winners on the tiebreaker', () => {
    expect(winnerLines({ winnerIds: ['a', 'b'], points: 42, tiebreak: { title: 48 } }, es).detail).toBe('On the tiebreaker: the game had 48 points.')
  })
})

describe('boardColumns', () => {
  it('focused game alone', () => {
    const a = bg({ status: 'in_progress' }); const b = bg()
    expect(boardColumns([a, b], b.id, NOW)).toEqual([{ game: b, wide: false }])
  })
  it('two live plus the next as wide', () => {
    const l1 = bg({ status: 'in_progress' }); const l2 = bg({ status: 'in_progress' }); const nx = bg(); const later = bg()
    expect(boardColumns([l1, l2, nx, later], null, NOW)).toEqual([
      { game: l1, wide: false }, { game: l2, wide: false }, { game: nx, wide: true },
    ])
  })
  it('nothing live: the next game, not wide', () => {
    const f = bg({ status: 'final' }); const nx = bg()
    expect(boardColumns([f, nx], null, NOW)).toEqual([{ game: nx, wide: false }])
  })
  it('nothing left to play', () => {
    expect(boardColumns([bg({ status: 'final' })], null, NOW)).toEqual([])
  })
})

describe('stackChips', () => {
  const col = (wide = false): BoardColumn => ({ game: bg({ status: 'in_progress' }), wide })
  it('false for 0, 1 or 2 columns a phone shows', () => {
    expect(stackChips([])).toBe(false)
    expect(stackChips([col()])).toBe(false)
    expect(stackChips([col(), col()])).toBe(false)
  })
  it('true for 3', () => expect(stackChips([col(), col(), col()])).toBe(true))
  it('leaves the wide column out (a phone hides it)', () => {
    expect(stackChips([col(), col(), col(true)])).toBe(false)
    expect(stackChips([col(), col(), col(), col(true)])).toBe(true)
  })
})

describe('pickSplit', () => {
  it('counts only picks that are one of the two teams', () => {
    const g = bg()
    const es = [entry('1', 'a', { [g.id]: 'H' }), entry('2', 'b', { [g.id]: 'H' }), entry('3', 'c', { [g.id]: 'A' }), entry('4', 'd', { [g.id]: 'X' }), entry('5', 'e', {})]
    expect(pickSplit(g, es)).toEqual({ home: 2, away: 1 })
  })
})

describe('chipFor', () => {
  const fin = (h: number, a: number) => bg({ status: 'final', homeScore: h, awayScore: a })
  it('win', () => expect(chipFor(fin(24, 17), 'H', teams, none)).toMatchObject({ abbr: 'H', tone: 'win', text: '+7' }))
  it('lose', () => expect(chipFor(fin(24, 17), 'A', teams, none)).toMatchObject({ tone: 'lose', text: '−7' }))
  it('pending', () => expect(chipFor(bg(), 'H', teams, none)).toMatchObject({ tone: 'pending', text: '' }))
  it('dead with a result', () => {
    const g = bg({ round: 'qf', status: 'final', homeScore: 30, awayScore: 16 })
    expect(chipFor(g, 'X', teams, new Set(['X']))).toMatchObject({ abbr: 'X', tone: 'lose', dead: true, text: '−14' })
  })
  it('dead before the game', () => {
    const g = bg({ round: 'sf' })
    expect(chipFor(g, 'X', teams, new Set(['X']))).toMatchObject({ tone: 'out', dead: true, text: 'out' })
  })
  it('void', () => expect(chipFor(bg({ voided: true }), 'H', teams, none)).toMatchObject({ tone: 'void', text: 'void' }))
  it('no pick', () => expect(chipFor(fin(24, 17), undefined, teams, none)).toMatchObject({ abbr: '—', text: '' }))
})

describe('movement', () => {
  const row = (baseRank: number, rank: number): Standing => ({ entryId: 'e', total: 0, base: 0, rank, baseRank })
  it('null when nothing is live', () => expect(movement(row(8, 5), false)).toBeNull())
  it('up', () => expect(movement(row(8, 5), true)).toEqual({ dir: 'up', places: 3 }))
  it('down', () => expect(movement(row(3, 5), true)).toEqual({ dir: 'down', places: 2 }))
  it('same', () => expect(movement(row(4, 4), true)).toEqual({ dir: 'same', places: 0 }))
})

describe('focusLines', () => {
  const fin = bg({ status: 'final', homeScore: 20, awayScore: 10 })
  const live = bg({ status: 'in_progress', homeScore: 7, awayScore: 3 })
  const qf = bg({ round: 'qf', slot: 'QFA', home: team('X'), away: team('Y') })
  const games = [fin, live, qf]
  const entries = [
    entry('e1', 'Ann', { [fin.id]: 'H', [live.id]: 'A' }),
    entry('e2', 'Bob', { [fin.id]: 'H', [live.id]: 'H' }),
    entry('e3', 'Cy', { [fin.id]: 'A', [live.id]: 'H' }),
    entry('e4', 'Di', { [fin.id]: 'A' }),
  ]
  const board = boardOf(games, entries)
  const rows = standings(games, entries)
  const rank = (id: string) => rows.find(r => r.entryId === id)!.rank

  it('pick line with counts and what-if places matching standings()', () => {
    const lines = focusLines(board, rows, live, ['e3'])
    expect(lines).toHaveLength(1)
    const l = lines[0]
    if (l.kind !== 'pick') throw new Error('expected pick')
    const ahead = rows.filter(r => r.rank < rank('e3'))
    expect(l.rank).toBe(rank('e3'))
    expect(l.ahead).toBe(ahead.length)
    expect(l.against).toBe(ahead.filter(r => entries.find(e => e.id === r.entryId)!.picks[live.id] === 'A').length)
    expect(l.pickAbbr).toBe('H'); expect(l.otherAbbr).toBe('A')
    const at = (hypo: { home: number; away: number }) => standings(games, entries, { [live.id]: hypo }).find(r => r.entryId === 'e3')!.rank
    expect(l.ifPickBy10).toBe(at({ home: 10, away: 0 }))
    expect(l.ifOtherBy10).toBe(at({ home: 0, away: 10 }))
    expect(l.ifPickBy10).not.toBe(l.ifOtherBy10)
  })
  it('what-ifs follow the entry when it picked the away side', () => {
    const l = focusLines(board, rows, live, ['e1'])[0]
    if (l.kind !== 'pick') throw new Error('expected pick')
    const at = (hypo: { home: number; away: number }) => standings(games, entries, { [live.id]: hypo }).find(r => r.entryId === 'e1')!.rank
    expect(l.ifPickBy10).toBe(at({ home: 0, away: 10 }))
    expect(l.ifOtherBy10).toBe(at({ home: 10, away: 0 }))
  })
  it('counts as against only the entries ahead that have the other team: no pick and an eliminated pick do not count', () => {
    const won = bg({ status: 'final', homeScore: 30, awayScore: 0 }) // H by 30
    const out = bg({ round: 'qf', status: 'final', homeScore: 20, awayScore: 10, home: team('X'), away: team('Y') }) // Y is out
    const sf = bg({ round: 'sf', status: 'in_progress', homeScore: 7, awayScore: 3 })
    const gs = [won, out, sf]
    const es = [
      entry('p', 'Pat', { [won.id]: 'H', [sf.id]: 'A' }), //   ahead, has the other team
      entry('q', 'Quinn', { [won.id]: 'H' }), //               ahead, no pick on the semifinal
      entry('r', 'Ray', { [won.id]: 'H', [sf.id]: 'Y' }), //   ahead, an eliminated pick
      entry('s', 'Sam', { [won.id]: 'A', [sf.id]: 'H' }),
    ]
    expect(eliminatedTeams(gs).has('Y')).toBe(true)
    const l = focusLines(boardOf(gs, es), standings(gs, es), sf, ['s'])[0]
    expect(l).toMatchObject({ kind: 'pick', pickAbbr: 'H', otherAbbr: 'A', ahead: 3, against: 1 })
  })
  it('none for an entry with no pick', () => {
    expect(focusLines(board, rows, live, ['e4'])).toEqual([{ kind: 'none', entryId: 'e4', entryName: 'Di' }])
  })
  it('dead for an eliminated playoff pick', () => {
    const sf = bg({ round: 'sf', slot: 'SFA', home: team('H'), away: team('A') })
    const out = bg({ round: 'qf', status: 'final', homeScore: 10, awayScore: 20, home: team('X'), away: team('Y') })
    const gs = [out, sf]
    const es = [entry('e1', 'Ann', { [sf.id]: 'X' })]
    expect(eliminatedTeams(gs).has('X')).toBe(true)
    const b = boardOf(gs, es)
    expect(focusLines(b, standings(gs, es), sf, ['e1'])).toEqual([{ kind: 'dead', entryId: 'e1', entryName: 'Ann', pickAbbr: 'X' }])
  })
  it('at most two lines, in rank order', () => {
    const lines = focusLines(board, rows, live, ['e3', 'e1', 'e2'])
    expect(lines).toHaveLength(2)
    const order = rows.filter(r => ['e3', 'e1', 'e2'].includes(r.entryId)).slice(0, 2).map(r => r.entryId)
    expect(lines.map(l => l.entryId)).toEqual(order)
  })
  it('empty for a final game or a missing team', () => {
    expect(focusLines(board, rows, fin, ['e1'])).toEqual([])
    expect(focusLines(board, rows, bg({ home: null }), ['e1'])).toEqual([])
  })
})

describe('matchEntries', () => {
  const es = [entry('1', 'Kelly N.', {}), entry('2', 'Bob', {}), entry('3', 'Ann', {})]
  it('ignores case and outer spaces', () => expect([...matchEntries(es, ' ke ')]).toEqual(['1']))
  it('blank matches all', () => expect(matchEntries(es, '   ').size).toBe(3))
  it('a match keeps its true rank', () => {
    const g = bg({ status: 'final', homeScore: 10, awayScore: 0 })
    const picks = [entry('1', 'Kelly N.', { [g.id]: 'A' }), entry('2', 'Bob', { [g.id]: 'H' }), entry('3', 'Ann', { [g.id]: 'H' })]
    const rows = standings([g], picks)
    const ids = matchEntries(picks, 'kelly')
    expect([...ids]).toEqual(['1'])
    expect(rows.find(r => r.entryId === '1')!.rank).toBe(3)
  })
})

describe('gameStatusText', () => {
  it('void and final', () => {
    expect(gameStatusText(bg({ voided: true }), CT)).toBe('Void')
    expect(gameStatusText(bg({ status: 'final' }), CT)).toBe('Final')
  })
  it('live quarter, overtime and half', () => {
    expect(gameStatusText(bg({ status: 'in_progress', period: 3, clock: '4:12' }), CT)).toBe('Q3 4:12')
    expect(gameStatusText(bg({ status: 'in_progress', period: 5, clock: '0:45' }), CT)).toBe('OT 0:45')
    expect(gameStatusText(bg({ status: 'in_progress', period: 2, clock: '0:00' }), CT)).toBe('Half')
  })
  it("scheduled in the viewer's zone, or TBD", () => {
    expect(gameStatusText(bg({ kickoffAt: '2026-12-19T20:30:00Z' }), CT)).toBe('Sat 2:30 PM')
    expect(gameStatusText(bg({ kickoffTbd: true }), CT)).toBe('Time TBD')
    expect(gameStatusText(bg({ kickoffAt: null }), CT)).toBe('Time TBD')
  })
})

describe('gameTitle', () => {
  it('a bowl keeps its name', () => expect(gameTitle(bg({ name: 'Rose Bowl' }))).toBe('Rose Bowl'))
  it('an unscheduled playoff row is named by its place', () => {
    expect(gameTitle(bg({ round: 'qf', slot: 'QFA', kickoffAt: null, name: 'Quarterfinal' }))).toBe("Quarterfinal · 1 seed's game")
  })
  it('a scheduled playoff row keeps its name', () => {
    expect(gameTitle(bg({ round: 'qf', slot: 'QFA', name: 'Orange Bowl' }))).toBe('Orange Bowl')
  })
  it('the final has no place text, so its name', () => {
    expect(gameTitle(bg({ round: 'final', slot: 'F', kickoffAt: null, name: 'National Championship' }))).toBe('National Championship')
  })
})

describe('pollDelayMs', () => {
  const now = new Date('2026-12-20T12:00:00Z')
  it('30s nine minutes before a kickoff', () => {
    expect(pollDelayMs([bg({ kickoffAt: '2026-12-20T12:09:00Z' })], now)).toBe(30_000)
  })
  it('30s while a game is live', () => {
    expect(pollDelayMs([bg({ status: 'in_progress' })], now)).toBe(30_000)
  })
  it('5 minutes when the next kickoff is tomorrow', () => {
    expect(pollDelayMs([bg({ kickoffAt: '2026-12-21T12:00:00Z' })], now)).toBe(300_000)
  })
})
