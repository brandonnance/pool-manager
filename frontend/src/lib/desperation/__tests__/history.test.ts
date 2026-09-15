import { describe, it, expect } from 'vitest'
import { stripWeeks, summarizeStoredWeek, weekCellsForEntry, type StoredWeekScore } from '../history'
import type { NdWeek, WeekScore } from '../types'

function week(n: number, status: NdWeek['status'], lockIso: string): NdWeek {
  return {
    id: `w${n}`,
    season_year: 2026,
    week_number: n,
    lock_at: lockIso,
    first_kickoff_at: null,
    last_kickoff_at: null,
    status,
    finalized_at: status === 'final' ? lockIso : null,
  }
}

const W1 = week(1, 'final', '2026-09-13T17:00:00Z')
const W2 = week(2, 'open', '2026-09-20T17:00:00Z')
const W3 = week(3, 'upcoming', '2026-09-27T17:00:00Z')
const WEEKS = [W1, W2, W3]
/** Tuesday of Week 2: Week 1 is done, Week 2 has not locked. */
const TUESDAY = new Date('2026-09-15T12:00:00Z')

function stored(over: Partial<StoredWeekScore>): StoredWeekScore {
  return {
    entry_id: 'e1',
    week_number: 1,
    points: 0,
    correct_picks: 0,
    qualifying_picks: 0,
    picks_made: 0,
    is_perfect: false,
    finalized: true,
    ...over,
  }
}

describe('stripWeeks', () => {
  it('keeps every week up to and including the current one, in order', () => {
    expect(stripWeeks(WEEKS, W2).map((w) => w.week_number)).toEqual([1, 2])
  })
  it('is empty with no current week', () => {
    expect(stripWeeks(WEEKS, null)).toEqual([])
  })
})

describe('summarizeStoredWeek', () => {
  it('no picks made → no_picks, zero everything', () => {
    expect(summarizeStoredWeek(stored({ picks_made: 0 }))).toEqual({
      state: 'no_picks', right: 0, counted: 0, points: 0, pointsLabel: 'pts',
    })
  })
  it('a wrong pick → busted with 0 points', () => {
    const r = summarizeStoredWeek(stored({ picks_made: 5, qualifying_picks: 5, correct_picks: 4, points: 0 }))
    expect(r).toEqual({ state: 'busted', right: 4, counted: 5, points: 0, pointsLabel: 'pts' })
  })
  it('all correct in a decided week → perfect with the stored points', () => {
    const r = summarizeStoredWeek(stored({ picks_made: 7, qualifying_picks: 7, correct_picks: 7, points: 28, is_perfect: true }))
    expect(r).toEqual({ state: 'perfect', right: 7, counted: 7, points: 28, pointsLabel: 'pts' })
  })
  it('undecided with nothing wrong yet → alive, showing the max still possible', () => {
    const r = summarizeStoredWeek(stored({ picks_made: 4, qualifying_picks: 2, correct_picks: 2, points: 0, finalized: false }))
    expect(r).toEqual({ state: 'alive', right: 2, counted: 4, points: 10, pointsLabel: 'max' })
  })
})

describe('weekCellsForEntry', () => {
  const strip = stripWeeks(WEEKS, W2)
  const live: WeekScore = {
    picksMade: 3, correct: 1, wrong: 0, pending: 2, voided: 0, qualifying: 1,
    busted: false, complete: false, potentialPoints: 6, finalPoints: null,
  }

  it('a past week is visible to everyone, from the stored row', () => {
    const cells = weekCellsForEntry({
      weeks: strip,
      stored: new Map([[1, stored({ picks_made: 7, qualifying_picks: 7, correct_picks: 7, points: 28, is_perfect: true })]]),
      live: new Map(),
      isMe: false,
      now: TUESDAY,
    })
    expect(cells[0]).toEqual({
      week_number: 1, final: true,
      result: { state: 'perfect', right: 7, counted: 7, points: 28, pointsLabel: 'pts' },
    })
  })

  it("the current week is hidden for other players until it locks", () => {
    const cells = weekCellsForEntry({ weeks: strip, stored: new Map(), live: new Map([[2, live]]), isMe: false, now: TUESDAY })
    expect(cells[1]).toEqual({ week_number: 2, final: false, result: null })
  })

  it('the current week is always visible to me, using the live score', () => {
    const cells = weekCellsForEntry({ weeks: strip, stored: new Map(), live: new Map([[2, live]]), isMe: true, now: TUESDAY })
    expect(cells[1]).toEqual({
      week_number: 2, final: false,
      result: { state: 'alive', right: 1, counted: 3, points: 6, pointsLabel: 'max' },
    })
  })

  it('once the current week locks, others see it too', () => {
    const sundayAfternoon = new Date('2026-09-20T20:00:00Z')
    const cells = weekCellsForEntry({ weeks: strip, stored: new Map(), live: new Map([[2, live]]), isMe: false, now: sundayAfternoon })
    expect(cells[1].result?.state).toBe('alive')
  })

  it('a live score beats a stale stored row for the same week', () => {
    const cells = weekCellsForEntry({
      weeks: strip,
      stored: new Map([[2, stored({ week_number: 2, picks_made: 3, qualifying_picks: 0, correct_picks: 0, finalized: false })]]),
      live: new Map([[2, live]]),
      isMe: true,
      now: TUESDAY,
    })
    expect(cells[1].result?.right).toBe(1)
  })

  it('a past week with no row (joined later, never picked) reads as no picks', () => {
    const cells = weekCellsForEntry({ weeks: strip, stored: new Map(), live: new Map(), isMe: false, now: TUESDAY })
    expect(cells[0].result).toEqual({ state: 'no_picks', right: 0, counted: 0, points: 0, pointsLabel: 'pts' })
  })

  it('never includes future weeks', () => {
    const cells = weekCellsForEntry({ weeks: strip, stored: new Map(), live: new Map(), isMe: true, now: TUESDAY })
    expect(cells.map((c) => c.week_number)).toEqual([1, 2])
  })
})
