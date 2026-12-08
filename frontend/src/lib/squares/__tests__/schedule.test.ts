import { describe, it, expect } from 'vitest'
import { centralDayKey, formatCentralDay, formatCentralTime, groupGamesByDay, NO_DATE_LABEL, orderDaysForViewing } from '../schedule'

describe('Central time formatting', () => {
  it('shows kickoff in Central time', () => {
    // 22:30 UTC on Dec 15 is 4:30 PM Central (CST, UTC-6)
    expect(formatCentralTime('2026-12-15T22:30:00Z')).toBe('4:30 PM CT')
  })

  it('puts a late-evening game on its Central day, not the UTC day', () => {
    // 02:00 UTC Dec 16 is 8:00 PM Central on Dec 15
    expect(centralDayKey('2026-12-16T02:00:00Z')).toBe('2026-12-15')
    expect(formatCentralDay('2026-12-16T02:00:00Z')).toBe('Tuesday, December 15')
    expect(formatCentralTime('2026-12-16T02:00:00Z')).toBe('8:00 PM CT')
  })

  it('handles New Year\'s Eve night games', () => {
    expect(centralDayKey('2027-01-01T00:30:00Z')).toBe('2026-12-31')
  })
})

describe('groupGamesByDay', () => {
  const g = (id: string, game_time: string | null, display_order = 0) => ({ id, game_time, display_order })

  it('groups by Central day in date order, games by kickoff within a day', () => {
    const days = groupGamesByDay([
      g('c', '2026-12-19T20:30:00Z'),
      g('a', '2026-12-16T02:00:00Z'),
      g('b', '2026-12-19T17:00:00Z'),
    ])
    expect(days.map((d) => [d.key, d.games.map((x) => x.id)])).toEqual([
      ['2026-12-15', ['a']],
      ['2026-12-19', ['b', 'c']],
    ])
    expect(days[1].label).toBe('Saturday, December 19')
  })

  it('keeps games with no kickoff time in a last group instead of dropping them', () => {
    const days = groupGamesByDay([g('x', null, 2), g('a', '2026-12-19T17:00:00Z'), g('y', null, 1)])
    expect(days).toHaveLength(2)
    expect(days[1]).toMatchObject({ key: null, label: NO_DATE_LABEL })
    expect(days[1].games.map((x) => x.id)).toEqual(['y', 'x'])
  })

  it('returns every game exactly once', () => {
    const games = [g('a', '2026-12-19T17:00:00Z'), g('b', null), g('c', '2027-01-26T00:30:00Z'), g('d', '2026-12-19T17:00:00Z', 5)]
    const out = groupGamesByDay(games).flatMap((d) => d.games.map((x) => x.id))
    expect(out.sort()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('returns no groups for no games', () => {
    expect(groupGamesByDay([])).toEqual([])
  })
})

describe('orderDaysForViewing', () => {
  const day = (key: string | null, statuses: string[] = ['scheduled']) => ({
    key,
    label: key ?? 'Date to be announced',
    games: statuses.map((status) => ({ status })),
  })

  it('puts today and later days first in date order, then earlier days most recent first', () => {
    const days = [day('2026-12-19', ['final']), day('2026-12-20', ['final']), day('2026-12-26'), day('2026-12-27')]
    const { upcoming, earlier } = orderDaysForViewing(days, '2026-12-26')
    expect(upcoming.map((d) => d.key)).toEqual(['2026-12-26', '2026-12-27'])
    expect(earlier.map((d) => d.key)).toEqual(['2026-12-20', '2026-12-19'])
  })

  it('keeps an earlier day on top while one of its games is still being played', () => {
    const days = [day('2026-12-25', ['final', 'in_progress']), day('2026-12-26')]
    const { upcoming, earlier } = orderDaysForViewing(days, '2026-12-26')
    expect(upcoming.map((d) => d.key)).toEqual(['2026-12-25', '2026-12-26'])
    expect(earlier).toEqual([])
  })

  it('lists games with no date after the upcoming days, never dropping them', () => {
    const days = [day('2026-12-19', ['final']), day('2026-12-26'), day(null)]
    const { upcoming, earlier } = orderDaysForViewing(days, '2026-12-26')
    expect(upcoming.map((d) => d.key)).toEqual(['2026-12-26', null])
    expect(earlier.map((d) => d.key)).toEqual(['2026-12-19'])
    expect(upcoming.length + earlier.length).toBe(days.length)
  })

  it('before the season everything is upcoming', () => {
    const days = [day('2026-12-19'), day('2026-12-20')]
    expect(orderDaysForViewing(days, '2026-12-06').earlier).toEqual([])
  })
})
