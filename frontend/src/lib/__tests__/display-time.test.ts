import { describe, it, expect } from 'vitest'
import { SITE_TIMEZONE, dayKey, fmtClock, fmtClockZone, fmtDate, fmtDayAt, fmtDayHeading, fmtMoment, fmtMonthDay, fmtShortDay, fmtWeekdayClock, zoneName } from '../display-time'

// 9:30 PM Friday in New York, 8:30 PM in Chicago, 6:30 PM in Los Angeles, Saturday in London
const LATE = '2026-12-12T02:30:00Z'
const CT = 'America/Chicago'
const PT = 'America/Los_Angeles'

describe('display times', () => {
  it('one zone for everyone means Eastern', () => {
    expect(SITE_TIMEZONE).toBe('America/New_York')
    expect(fmtMoment(LATE, SITE_TIMEZONE)).toBe('Fri, Dec 11 at 9:30 PM ET')
  })

  it('every form follows the zone it is given, the day included', () => {
    expect([SITE_TIMEZONE, CT, PT].map((z) => fmtMoment(LATE, z))).toEqual([
      'Fri, Dec 11 at 9:30 PM ET', 'Fri, Dec 11 at 8:30 PM CT', 'Fri, Dec 11 at 6:30 PM PT',
    ])
    expect(fmtDayHeading(LATE, 'Europe/London')).toBe('Saturday, Dec 12')
    expect(dayKey(LATE, 'Europe/London')).toBe('2026-12-12')
    expect(dayKey(LATE, CT)).toBe('2026-12-11')
    expect(fmtShortDay(LATE, CT)).toBe('Fri, Dec 11')
    expect(fmtMonthDay(LATE, CT)).toBe('12/11')
    expect(fmtClock(LATE, CT)).toBe('8:30 PM')
    expect(fmtClockZone(LATE, CT)).toBe('8:30 PM CT')
    expect(fmtWeekdayClock(LATE, PT)).toBe('Fri 6:30 PM PT')
    expect(fmtDayAt(LATE, CT)).toBe('Friday at 8:30 PM CT')
    expect(fmtDate(LATE, CT)).toBe('12/11/2026')
  })

  it('the zone name is the same in summer and winter, and readable outside the United States', () => {
    expect(zoneName('2026-07-01T12:00:00Z', SITE_TIMEZONE)).toBe('ET')
    expect(zoneName(LATE, SITE_TIMEZONE)).toBe('ET')
    expect(zoneName(LATE, 'America/Denver')).toBe('MT')
    expect(zoneName(LATE, 'Asia/Tokyo')).toBe('GMT+9')
  })

  it('uses plain spaces, so the server and every browser write the same text', () => {
    expect(fmtMoment(LATE, CT)).not.toMatch(/[  ]/)
  })
})
