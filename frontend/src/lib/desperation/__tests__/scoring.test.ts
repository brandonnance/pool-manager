import { describe, it, expect } from 'vitest'
import { triangular, deriveWinner, scoreWeek, entryWeekState, rankByPoints, summarizeWeekScore, sumSeasonPoints } from '../scoring'
import type { NdGame, NdPick } from '../types'

function game(id: string, over: Partial<NdGame> = {}): NdGame {
  return {
    id,
    season_year: 2026,
    week_number: 1,
    espn_game_id: id,
    home_team: 'Home', home_abbr: 'HM', home_logo: null,
    away_team: 'Away', away_abbr: 'AW', away_logo: null,
    kickoff_at: '2026-09-13T17:00:00Z',
    venue: null, neutral_site: false,
    home_score: null, away_score: null,
    status: 'scheduled', period: null, clock: null,
    winner: null, qualifies: false,
    ...over,
  }
}
const finalHome = (id: string) => game(id, { status: 'final', home_score: 24, away_score: 17, winner: 'home', qualifies: true })
const finalAway = (id: string) => game(id, { status: 'final', home_score: 10, away_score: 27, winner: 'away', qualifies: true })
const tie = (id: string) => game(id, { status: 'final', home_score: 20, away_score: 20, winner: 'tie', qualifies: false })
const canceled = (id: string) => game(id, { status: 'canceled' })
const live = (id: string) => game(id, { status: 'in_progress', home_score: 7, away_score: 3 })

describe('triangular', () => {
  it('matches the rules table', () => {
    const table = [0, 1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66, 78, 91, 105, 120, 136]
    table.forEach((pts, n) => expect(triangular(n)).toBe(pts))
  })
  it('is 0 for negatives', () => expect(triangular(-3)).toBe(0))
})

describe('deriveWinner', () => {
  it('returns null unless final', () => {
    expect(deriveWinner({ status: 'in_progress', home_score: 7, away_score: 3 })).toBeNull()
  })
  it('detects home, away, tie', () => {
    expect(deriveWinner({ status: 'final', home_score: 24, away_score: 17 })).toBe('home')
    expect(deriveWinner({ status: 'final', home_score: 10, away_score: 27 })).toBe('away')
    expect(deriveWinner({ status: 'final', home_score: 20, away_score: 20 })).toBe('tie')
  })
})

describe('scoreWeek', () => {
  it('perfect 5-pick week scores 15', () => {
    const games = ['a', 'b', 'c', 'd', 'e'].map(finalHome)
    const picks: NdPick[] = games.map((g) => ({ game_id: g.id, selection: 'home' }))
    const s = scoreWeek(picks, games)
    expect(s).toMatchObject({ picksMade: 5, correct: 5, wrong: 0, qualifying: 5, busted: false, complete: true, finalPoints: 15 })
    expect(entryWeekState(s)).toBe('perfect')
  })

  it('one wrong pick zeroes the week (rules §6 example)', () => {
    const games = [finalHome('a'), finalHome('b'), finalHome('c'), finalHome('d'), finalAway('e')]
    const picks: NdPick[] = games.map((g) => ({ game_id: g.id, selection: 'home' }))
    const s = scoreWeek(picks, games)
    expect(s.correct).toBe(4)
    expect(s.wrong).toBe(1)
    expect(s.busted).toBe(true)
    expect(s.finalPoints).toBe(0)
    expect(s.potentialPoints).toBe(0)
    expect(entryWeekState(s)).toBe('busted')
  })

  it('a tie disappears: 6 picks, 1 tie, 5 correct → 15 (rules §7 example)', () => {
    const games = [finalHome('a'), finalHome('b'), finalHome('c'), finalHome('d'), finalHome('e'), tie('f')]
    const picks: NdPick[] = games.map((g) => ({ game_id: g.id, selection: 'home' }))
    const s = scoreWeek(picks, games)
    expect(s.voided).toBe(1)
    expect(s.qualifying).toBe(5)
    expect(s.finalPoints).toBe(15)
  })

  it('a canceled game disappears the same way', () => {
    const games = [finalHome('a'), finalHome('b'), canceled('c')]
    const picks: NdPick[] = games.map((g) => ({ game_id: g.id, selection: 'home' }))
    expect(scoreWeek(picks, games).finalPoints).toBe(3)
  })

  it('is provisional while games are pending, and potential reflects remaining picks', () => {
    const games = [finalHome('a'), finalHome('b'), live('c'), game('d')]
    const picks: NdPick[] = games.map((g) => ({ game_id: g.id, selection: 'home' }))
    const s = scoreWeek(picks, games)
    expect(s.complete).toBe(false)
    expect(s.finalPoints).toBeNull()
    expect(s.pending).toBe(2)
    expect(s.potentialPoints).toBe(triangular(4))
    expect(entryWeekState(s)).toBe('alive')
  })

  it('busted stays busted even with games pending', () => {
    const games = [finalAway('a'), live('b'), game('c')]
    const picks: NdPick[] = games.map((g) => ({ game_id: g.id, selection: 'home' }))
    const s = scoreWeek(picks, games)
    expect(s.busted).toBe(true)
    expect(s.potentialPoints).toBe(0)
    expect(s.finalPoints).toBeNull()
  })

  it('zero picks is 0 points and no_picks state', () => {
    const s = scoreWeek([], [finalHome('a')])
    expect(s.finalPoints).toBe(0)
    expect(entryWeekState(s)).toBe('no_picks')
  })

  it('all picks tied → 0 points but not busted', () => {
    const games = [tie('a'), tie('b')]
    const picks: NdPick[] = games.map((g) => ({ game_id: g.id, selection: 'home' }))
    const s = scoreWeek(picks, games)
    expect(s.busted).toBe(false)
    expect(s.qualifying).toBe(0)
    expect(s.finalPoints).toBe(0)
  })

  it('ignores picks on unknown games', () => {
    const s = scoreWeek([{ game_id: 'zzz', selection: 'home' }], [finalHome('a')])
    expect(s.picksMade).toBe(0)
  })
})

describe('rankByPoints', () => {
  it('shares ranks on ties with no tiebreaker (1, 2, 2, 4)', () => {
    const r = rankByPoints([
      { entryId: 'a', points: 50 },
      { entryId: 'b', points: 30 },
      { entryId: 'c', points: 30 },
      { entryId: 'd', points: 10 },
    ])
    expect(r.map((x) => [x.entryId, x.rank, x.tied])).toEqual([
      ['a', 1, false], ['b', 2, true], ['c', 2, true], ['d', 4, false],
    ])
  })
})

describe('summarizeWeekScore (X/Y · points)', () => {
  const pick = (g: NdGame): NdPick => ({ game_id: g.id, selection: 'home' })

  it('alive: right/counted with the max still on the table', () => {
    const games = [finalHome('a'), finalHome('b'), finalHome('c'), live('d'), game('e'), game('f'), game('g')]
    const s = summarizeWeekScore(scoreWeek(games.map(pick), games))
    expect(s).toMatchObject({ state: 'alive', right: 3, counted: 7, voided: 0, points: 28, pointsLabel: 'max' })
  })

  it('busted: the max goes to 0 the moment one pick loses, right/counted still shown', () => {
    const games = [finalHome('a'), finalHome('b'), finalHome('c'), finalAway('d'), game('e'), game('f'), game('g')]
    const s = summarizeWeekScore(scoreWeek(games.map(pick), games))
    expect(s).toMatchObject({ state: 'busted', right: 3, counted: 7, points: 0, pointsLabel: 'pts' })
  })

  it('perfect: final points once every picked game is done', () => {
    const games = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(finalHome)
    const s = summarizeWeekScore(scoreWeek(games.map(pick), games))
    expect(s).toMatchObject({ state: 'perfect', right: 7, counted: 7, points: 28, pointsLabel: 'pts' })
  })

  it('a tie drops out of the denominator and the max', () => {
    const games = [finalHome('a'), tie('b'), game('c')]
    const s = summarizeWeekScore(scoreWeek(games.map(pick), games))
    expect(s).toMatchObject({ right: 1, counted: 2, voided: 1, points: 3, pointsLabel: 'max' })
  })

  it('before any kickoff: 0/N right with the full max', () => {
    const games = ['a', 'b', 'c'].map((id) => game(id))
    const s = summarizeWeekScore(scoreWeek(games.map(pick), games))
    expect(s).toMatchObject({ state: 'alive', right: 0, counted: 3, points: 6, pointsLabel: 'max' })
  })

  it('no picks: 0 points', () => {
    expect(summarizeWeekScore(scoreWeek([], [game('a')]))).toMatchObject({ state: 'no_picks', right: 0, counted: 0, points: 0 })
  })
})

describe('sumSeasonPoints', () => {
  it('adds finalized weeks only — an early-finished entry does not leak into Season midweek', () => {
    const totals = sumSeasonPoints([
      { entry_id: 'a', week_number: 1, points: 15, finalized: true },
      { entry_id: 'a', week_number: 2, points: 1, finalized: false }, // picked only the Wednesday game; week not over
      { entry_id: 'b', week_number: 1, points: 6, finalized: true },
      { entry_id: 'b', week_number: 2, points: 0, finalized: true },
    ], 17)
    expect(totals.get('a')).toBe(15)
    expect(totals.get('b')).toBe(6)
    expect(totals.has('c')).toBe(false)
  })

  it('stops at the last season week: the playoff week is never added', () => {
    const totals = sumSeasonPoints([
      { entry_id: 'a', week_number: 17, points: 10, finalized: true },
      { entry_id: 'a', week_number: 18, points: 136, finalized: true },
    ], 17)
    expect(totals.get('a')).toBe(10)
  })
})
