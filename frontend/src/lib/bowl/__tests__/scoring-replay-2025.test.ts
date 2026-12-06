// Replays the real 2025-26 postseason through the scoring module. Every expected number is plain
// arithmetic written here (from the ESPN fixture), never read back from scoring.ts.
import { describe, it, expect } from 'vitest'
import { rows2025, seeds25 } from './helpers'
import fx25 from './fixtures/espn-postseason-2025-final.json'
import { asTeam, type BowlGameRow } from '../sync'
import { scorePick, standings, eliminatedTeams, type ScoreGame, type ScoreEntry } from '../scoring'
import type { Slot } from '../bracket'

function toScoreGame(r: BowlGameRow): ScoreGame {
  const home = asTeam(r.home_team)
  const away = asTeam(r.away_team)
  return {
    id: r.id,
    round: r.round as ScoreGame['round'],
    status: r.status as ScoreGame['status'],
    voided: r.voided,
    home: home && { id: home.id },
    away: away && { id: away.id },
    homeScore: r.home_score,
    awayScore: r.away_score,
  }
}
const games = rows2025.map(toScoreGame)
const slotRow = (slot: Slot) => rows2025.find(r => r.bracket_slot === slot)!
const seedId = (n: number) => seeds25[n].id

// The eleven playoff games, copied by hand from fixtures/espn-postseason-2025-final.json.
// [slot, away abbr, away score, home abbr, home score]
const PLAYOFF: [Slot, string, number, string, number][] = [
  ['R1A', 'ALA', 34, 'OU', 24],
  ['R1B', 'MIA', 10, 'TA&M', 3],
  ['R1C', 'TULN', 10, 'MISS', 41],
  ['R1D', 'JMU', 34, 'ORE', 51],
  ['QFA', 'ALA', 3, 'IU', 38],
  ['QFB', 'MIA', 24, 'OSU', 14],
  ['QFC', 'MISS', 39, 'UGA', 34],
  ['QFD', 'ORE', 23, 'TTU', 0],
  ['SFA', 'ORE', 22, 'IU', 56],
  ['SFB', 'MIA', 31, 'MISS', 27],
  ['F', 'MIA', 21, 'IU', 27],
]

describe('2025 replay', () => {
  it('the playoff table matches the rows built from the fixture', () => {
    for (const [slot, aAbbr, aScore, hAbbr, hScore] of PLAYOFF) {
      const r = slotRow(slot)
      expect(asTeam(r.away_team)?.abbr, slot).toBe(aAbbr)
      expect(asTeam(r.home_team)?.abbr, slot).toBe(hAbbr)
      expect(r.away_score, slot).toBe(aScore)
      expect(r.home_score, slot).toBe(hScore)
      expect(r.status, slot).toBe('final')
    }
    expect(rows2025.filter(r => r.round !== 'bowl')).toHaveLength(PLAYOFF.length)
  })

  it('home pick in every bowl scores the sum of the fixture home-minus-away margins', () => {
    const playoffWords = ['First Round', 'Quarterfinal', 'Semifinal', 'National Championship']
    const events = fx25.events as unknown as {
      competitions: { notes?: { headline?: string }[]; competitors: { homeAway: string; score: string }[] }[]
    }[]
    const expected = events
      .filter(e => !playoffWords.some(w => (e.competitions[0].notes ?? []).some(n => (n.headline ?? '').includes(w))))
      .reduce((sum, e) => {
        const c = e.competitions[0].competitors
        const home = Number(c.find(x => x.homeAway === 'home')!.score)
        const away = Number(c.find(x => x.homeAway === 'away')!.score)
        return sum + (home - away)
      }, 0)
    const bowls = games.filter(g => g.round === 'bowl')
    expect(bowls.length).toBe(35)
    expect(expected).toBe(209)
    const entry: ScoreEntry = { id: 'home', name: 'Home', tiebreaker: 0, picks: Object.fromEntries(bowls.map(g => [g.id, g.home!.id])) }
    expect(standings(games, [entry])[0].total).toBe(expected)
  })

  // Picks by slot -> team id
  const picksOf = (bySlot: Partial<Record<Slot, string>>) => Object.fromEntries(Object.entries(bySlot).map(([slot, team]) => [slotRow(slot as Slot).id, team]))
  // Seeds: ALA 9, MIA 10, TULN 11, JMU 12, IU 1, MISS 6, ORE 5, OSU 2, UGA 3, TTU 4, OU 8, TA&M 7
  const actual: Record<Slot, string> = {
    R1A: seedId(9), R1B: seedId(10), R1C: seedId(6), R1D: seedId(5),
    QFA: seedId(1), QFB: seedId(10), QFC: seedId(6), QFD: seedId(5),
    SFA: seedId(1), SFB: seedId(10), F: seedId(1),
  }

  it('seeds line up with the table', () => {
    expect(seeds25[9].abbr).toBe('ALA')
    expect(seeds25[10].abbr).toBe('MIA')
    expect(seeds25[11].abbr).toBe('TULN')
    expect(seeds25[12].abbr).toBe('JMU')
    expect(seeds25[1].abbr).toBe('IU')
    expect(seeds25[6].abbr).toBe('MISS')
    expect(seeds25[5].abbr).toBe('ORE')
  })

  const e1: ScoreEntry = { id: 'e1', name: 'Chalk', tiebreaker: 60, picks: picksOf(actual) }
  // Every pick right: 10 + 7 + 31 + 17 (r1) + 35 + 10 + 5 + 23 (qf) + 34 + 4 (sf) + 6 (final) = 182
  const E1_POINTS = 182
  // ALA (9, won round one, lost QFA by 35) picked to win it all; everything else right.
  // r1 +65; QFA -35, QFB +10, QFC +5, QFD +23 (= +3); SFA ALA is out: -34, SFB +4 (= -30); final ALA is out: -6
  // 65 + 3 - 30 - 6 = 32
  const e2: ScoreEntry = {
    id: 'e2', name: 'Dead champ', tiebreaker: 0,
    picks: picksOf({ ...actual, QFA: seedId(9), SFA: seedId(9), F: seedId(9) }),
  }
  const E2_POINTS = 32
  // Underdogs 9-12 in round one and their quarterfinals, 9 and 10 in the semis, 9 in the final.
  // r1: ALA +10, MIA +7, TULN -31, JMU -17 = -31
  // qf: ALA -35, MIA +10, TULN (out) -5, JMU (out) -23 = -53
  // sf: SFA ALA (out) -34, SFB MIA +4 = -30; final: ALA (out) -6
  // -31 - 53 - 30 - 6 = -120
  const e3: ScoreEntry = {
    id: 'e3', name: 'Underdogs', tiebreaker: 0,
    picks: picksOf({
      R1A: seedId(9), R1B: seedId(10), R1C: seedId(11), R1D: seedId(12),
      QFA: seedId(9), QFB: seedId(10), QFC: seedId(11), QFD: seedId(12),
      SFA: seedId(9), SFB: seedId(10), F: seedId(9),
    }),
  }
  const E3_POINTS = -120
  // Same bracket as entry 1, closer to the 48 points scored in the title game (21 + 27).
  const e4: ScoreEntry = { id: 'e4', name: 'Close', tiebreaker: 50, picks: picksOf(actual) }

  it('the sum of the eleven margins is 182', () => {
    expect(PLAYOFF.reduce((s, [, , a, , h]) => s + Math.abs(h - a), 0)).toBe(E1_POINTS)
  })

  it('scores the three bracket entries', () => {
    const s = standings(games, [e1, e2, e3])
    const total = (id: string) => s.find(x => x.entryId === id)!.total
    expect(total('e1')).toBe(E1_POINTS)
    expect(total('e2')).toBe(E2_POINTS)
    expect(total('e3')).toBe(E3_POINTS)
    expect(s.map(x => [x.entryId, x.rank])).toEqual([['e1', 1], ['e2', 2], ['e3', 3]])
    expect(s.every(x => x.base === x.total)).toBe(true)
  })

  it('marks the dead champion pick dead in the semifinal and the final only', () => {
    const elim = eliminatedTeams(games)
    expect(elim.has(seedId(9))).toBe(true)
    const dead = (slot: Slot, e: ScoreEntry) => scorePick(games.find(g => g.id === slotRow(slot).id)!, e.picks[slotRow(slot).id], elim)
    expect(dead('QFA', e2)).toMatchObject({ points: -35, dead: false })
    expect(dead('SFA', e2)).toMatchObject({ points: -34, dead: true })
    expect(dead('F', e2)).toMatchObject({ points: -6, dead: true })
  })

  it('with the title game final, a closer tiebreaker ranks above an entry level on points', () => {
    const s = standings(games, [e1, e2, e3, e4])
    expect(s.map(x => [x.entryId, x.total, x.rank])).toEqual([
      ['e4', E1_POINTS, 1],
      ['e1', E1_POINTS, 2],
      ['e2', E2_POINTS, 3],
      ['e3', E3_POINTS, 4],
    ])
  })
})
