import { describe, it, expect } from 'vitest'
import { TBD_DATE_TIMEZONE, dayKey, fmtDayHeading, fmtKickoffTime, fmtLockLabel, fmtMonthDay } from '../format'

describe('bowl format', () => {
  it('lock label is the Central day and time', () => {
    expect(fmtLockLabel('2026-12-12T17:00:00.000Z')).toBe('Sat, Dec 12 at 11:00 AM Central')
    expect(fmtLockLabel('2025-12-14T01:00:00Z')).toBe('Sat, Dec 13 at 7:00 PM Central')
  })

  it('kickoff time is Central, with a plain space before AM/PM', () => {
    expect(fmtKickoffTime('2026-12-13T03:00:00Z')).toBe('9:00 PM')
    expect(fmtKickoffTime('2026-12-12T17:00:00.000Z')).toBe('11:00 AM')
    expect(fmtKickoffTime('2026-07-04T17:00:00Z')).toBe('12:00 PM') // daylight time, not a fixed offset
    expect(fmtLockLabel('2026-12-12T17:00:00.000Z')).not.toMatch(/[\u202F\u00A0]/)
  })

  it('day heading and key follow the Central calendar across UTC midnight', () => {
    expect(fmtDayHeading('2026-12-13T03:00:00Z')).toBe('Saturday, Dec 12')
    expect(dayKey('2026-12-13T03:00:00Z')).toBe('2026-12-12')
    expect(dayKey('2026-12-13T06:00:00Z')).toBe('2026-12-13')
  })

  it("an ESPN time-TBD placeholder keeps its own date when read in Eastern", () => {
    expect(dayKey('2027-01-01T05:00:00Z')).toBe('2026-12-31')
    expect(dayKey('2027-01-01T05:00:00Z', TBD_DATE_TIMEZONE)).toBe('2027-01-01')
    expect(fmtDayHeading('2027-01-01T05:00:00Z', TBD_DATE_TIMEZONE)).toBe('Friday, Jan 1')
  })

  it('month and day are the Central date, or the Eastern one when asked', () => {
    expect(fmtMonthDay('2026-12-28T01:00:00Z')).toBe('12/27')
    expect(fmtMonthDay('2026-12-27T17:00:00Z')).toBe('12/27')
    expect(fmtMonthDay('2027-01-01T05:00:00Z')).toBe('12/31')
    expect(fmtMonthDay('2027-01-01T05:00:00Z', TBD_DATE_TIMEZONE)).toBe('1/1')
  })
})
