import { describe, it, expect } from 'vitest'
import { dayKey, fmtMonthDay } from '@/lib/display-time'
import { dayZone } from '../format'

describe('the zone a game\'s day is read in', () => {
  it('is the viewer\'s, or Eastern for an ESPN time-TBD placeholder, which then keeps its own date', () => {
    expect(dayZone(false, 'America/Chicago')).toBe('America/Chicago')
    expect(dayKey('2027-01-01T05:00:00Z', 'America/Chicago')).toBe('2026-12-31')
    expect(dayKey('2027-01-01T05:00:00Z', dayZone(true, 'America/Chicago'))).toBe('2027-01-01')
    expect(fmtMonthDay('2027-01-01T05:00:00Z', dayZone(true, 'America/Los_Angeles'))).toBe('1/1')
  })
})
