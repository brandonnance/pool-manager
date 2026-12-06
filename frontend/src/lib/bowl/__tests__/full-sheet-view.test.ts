import { describe, it, expect } from 'vitest'
import type { BoardGame } from '../board'
import type { Round } from '../bracket'
import { roundTag, sheetHead, sheetStartGameId } from '../full-sheet-view'

const team = (id: string, abbr: string) => ({ id, abbr, name: `Team ${abbr}`, rank: null, logo: null })
const H = team('h', 'HOM')
const A = team('a', 'AWY')
let n = 0
function bg(over: Partial<BoardGame> = {}): BoardGame {
  n += 1
  return {
    id: `g${n}`, round: 'bowl', status: 'scheduled', voided: false,
    home: H, away: A, homeScore: null, awayScore: null,
    slot: null, name: `Bowl ${n}`, kickoffAt: '2026-12-20T18:00:00Z', kickoffTbd: false,
    period: null, clock: null, voidReason: null, ...over,
  }
}

describe('roundTag', () => {
  it('names each playoff round and leaves a bowl untagged', () => {
    const rounds: Round[] = ['bowl', 'r1', 'qf', 'sf', 'final']
    expect(rounds.map(roundTag)).toEqual([null, 'Round 1', 'Quarter', 'Semi', 'Final'])
  })
})

describe('sheetHead', () => {
  it('a final game: away then home with scores, the winner marked, Final', () => {
    const head = sheetHead(bg({ id: 'q', name: 'Orange Bowl', round: 'qf', slot: 'QFA', status: 'final', homeScore: 17, awayScore: 15 }))
    expect(head).toEqual({
      id: 'q',
      title: 'Orange Bowl',
      tag: 'Quarter',
      sides: [{ text: 'AWY 15', won: false }, { text: 'HOM 17', won: true }],
      status: 'Final',
      live: false,
    })
    expect(sheetHead(bg({ status: 'final', homeScore: 3, awayScore: 10 })).sides.map(s => s.won)).toEqual([true, false])
  })

  it('a final tie marks no winner', () => {
    expect(sheetHead(bg({ status: 'final', homeScore: 7, awayScore: 7 })).sides.map(s => s.won)).toEqual([false, false])
  })

  it('a live game: scores, no winner yet, the period and clock', () => {
    const head = sheetHead(bg({ status: 'in_progress', homeScore: 27, awayScore: 7, period: 3, clock: '4:12' }))
    expect(head.sides).toEqual([{ text: 'AWY 7', won: false }, { text: 'HOM 27', won: false }])
    expect(head.status).toBe('Q3 4:12')
    expect(head.live).toBe(true)
    expect(head.tag).toBeNull()
    expect(sheetHead(bg({ status: 'in_progress', homeScore: 0, awayScore: 0, period: 2, clock: '0:00' })).status).toBe('Half')
  })

  it('an upcoming game: the teams without scores and its date in Central', () => {
    // 7:00 PM Central on Dec 27 is already Dec 28 in UTC.
    const head = sheetHead(bg({ round: 'sf', slot: 'SFA', name: 'Peach Bowl', kickoffAt: '2026-12-28T01:00:00Z' }))
    expect(head.sides).toEqual([{ text: 'AWY', won: false }, { text: 'HOM', won: false }])
    expect(head.status).toBe('12/27')
    expect(head.tag).toBe('Semi')
    expect(head.live).toBe(false)
  })

  it('a time-TBD game keeps its own date; no kickoff reads Date TBD; a missing team reads TBD', () => {
    expect(sheetHead(bg({ kickoffAt: '2027-01-01T05:00:00Z', kickoffTbd: true })).status).toBe('1/1')
    const open = sheetHead(bg({ round: 'final', slot: 'F', name: 'National Championship', home: null, away: null, kickoffAt: null }))
    expect(open.status).toBe('Date TBD')
    expect(open.sides).toEqual([{ text: 'TBD', won: false }, { text: 'TBD', won: false }])
    expect(open.tag).toBe('Final')
    expect(open.title).toBe('National Championship')
  })

  it('a voided game reads Void, keeps any score and marks no winner', () => {
    const head = sheetHead(bg({ voided: true, status: 'final', homeScore: 21, awayScore: 3 }))
    expect(head.status).toBe('Void')
    expect(head.sides).toEqual([{ text: 'AWY 3', won: false }, { text: 'HOM 21', won: false }])
    expect(head.live).toBe(false)
    expect(sheetHead(bg({ voided: true, status: 'in_progress', homeScore: 7, awayScore: 0, period: 1, clock: '9:00' })).live).toBe(false)
  })

  it("title: a playoff slot's place in the bracket until it is scheduled", () => {
    expect(sheetHead(bg({ round: 'qf', slot: 'QFA', kickoffAt: null, name: 'Quarterfinal' })).title).toBe("Quarterfinal · 1 seed's game")
  })
})

describe('sheetStartGameId', () => {
  it('the first live game', () => {
    const games = [bg({ status: 'final' }), bg({ id: 'next' }), bg({ id: 'live1', status: 'in_progress' }), bg({ id: 'live2', status: 'in_progress' })]
    expect(sheetStartGameId(games)).toBe('live1')
  })

  it('with nothing live, the first game not final, skipping a voided one', () => {
    const games = [bg({ status: 'final' }), bg({ voided: true }), bg({ id: 'live-but-void', status: 'in_progress', voided: true }), bg({ id: 'next' }), bg()]
    expect(sheetStartGameId(games)).toBe('next')
  })

  it('null once every game is final', () => {
    expect(sheetStartGameId([bg({ status: 'final' }), bg({ status: 'final', voided: true })])).toBeNull()
    expect(sheetStartGameId([])).toBeNull()
  })
})
