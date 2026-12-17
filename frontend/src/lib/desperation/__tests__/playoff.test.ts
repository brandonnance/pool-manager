import { describe, it, expect } from 'vitest'
import { seasonFinish, seasonOver, type FinishInput } from '../playoff'

type Score = FinishInput['scores'][number]
const score = (entry_id: string, week_number: number, points: number, finalized = true): Score => ({ entry_id, week_number, points, finalized })

/** Twelve players. Season totals: p1 120, p2 110 … p12 10, all earned in Week 1. */
const players = Array.from({ length: 12 }, (_, i) => `p${i + 1}`)
const season = players.map((id, i) => score(id, 1, (12 - i) * 10))

function finish(over: Partial<FinishInput> & { week17?: string; week18?: string } = {}) {
  const { week17 = 'final', week18 = 'open', ...rest } = over
  return seasonFinish({
    seasonWeek: 17,
    playoffWeek: 18,
    weeks: [{ week_number: 17, status: week17 }, { week_number: 18, status: week18 }] as FinishInput['weeks'],
    entryIds: players,
    scores: season,
    ...rest,
  })
}

describe('seasonFinish', () => {
  it.each(['open', 'locked', 'in_progress'])('decides nothing while Week 17 is %s', (week17) => {
    expect(finish({ week17 })).toBeNull()
  })

  it('names the champion and the top ten, best first, once Week 17 is over', () => {
    expect(finish()).toEqual({ championIds: ['p1'], playoffIds: players.slice(0, 10), result: null })
  })

  it('ties for first share the title', () => {
    expect(finish({ scores: [...season, score('p2', 17, 10)] })?.championIds).toEqual(['p1', 'p2'])
  })

  it('everyone tied for 10th is in, and the next player is not', () => {
    const tied = finish({ scores: [...season, score('p11', 17, 10)] })
    expect(tied?.playoffIds).toEqual(players.slice(0, 11))
  })

  it('a tie above the line does not add places: 9, 9 and 11 leaves the 11th out', () => {
    const tied = finish({ scores: [...season, score('p10', 17, 10)] })
    expect(tied?.playoffIds).toEqual(players.slice(0, 10))
  })

  it('Week 18 points never move the season: an outsider with a perfect week stays outside', () => {
    const after = finish({ week18: 'final', scores: [...season, score('p12', 18, 136)] })
    expect(after?.championIds).toEqual(['p1'])
    expect(after?.playoffIds).not.toContain('p12')
    expect(after?.result?.rows.map((r) => r.entryId)).not.toContain('p12')
  })

  it('has no playoff places until the last Week 18 game ends', () => {
    expect(finish({ week18: 'in_progress', scores: [...season, score('p3', 18, 15, false)] })?.result).toBeNull()
  })

  it('ranks the playoff on Week 18 alone, everyone else at zero', () => {
    const { result } = finish({ week18: 'final', scores: [...season, score('p9', 18, 15), score('p4', 18, 6), score('p1', 18, 0)] })!
    expect(result!.winnerIds).toEqual(['p9'])
    expect(result!.rows.slice(0, 3).map((r) => [r.entryId, r.rank, r.points])).toEqual([['p9', 1, 15], ['p4', 2, 6], ['p1', 3, 0]])
    expect(result!.rows).toHaveLength(10)
    expect(result!.rows[2].tied).toBe(true)
  })

  it('playoff ties share the win', () => {
    expect(finish({ week18: 'final', scores: [...season, score('p9', 18, 15), score('p4', 18, 15)] })?.result?.winnerIds).toEqual(['p4', 'p9'])
  })

  it('names no playoff winner when nobody scored', () => {
    const { result } = finish({ week18: 'final' })!
    expect(result!.winnerIds).toEqual([])
    expect(result!.rows.every((r) => r.rank === 1 && r.tied)).toBe(true)
  })

  it('leaves out scores of people who are not in the standings (a disabled player), and the next one moves up', () => {
    const without = finish({ entryIds: players.filter((p) => p !== 'p1') })
    expect(without?.championIds).toEqual(['p2'])
    expect(without?.playoffIds).toEqual(players.slice(1, 11))
  })

  it('is not decided when the schedule has no Week 17', () => {
    expect(finish({ weeks: [] })).toBeNull()
  })
})

describe('seasonOver', () => {
  const over = (...weeks: Array<[number, string]>) =>
    seasonOver({ seasonWeek: 17, playoffWeek: 18, weeks: weeks.map(([week_number, status]) => ({ week_number, status })) as FinishInput['weeks'] })
  it('needs both the last season week and the playoff week final', () => {
    expect(over([17, 'final'], [18, 'final'])).toBe(true)
    expect(over([17, 'final'], [18, 'open'])).toBe(false)
    expect(over([17, 'in_progress'], [18, 'final'])).toBe(false)
    expect(over([17, 'final'])).toBe(false)
    expect(over()).toBe(false)
  })
})
