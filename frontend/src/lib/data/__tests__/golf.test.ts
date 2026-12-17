import { describe, it, expect } from 'vitest'
import { computeGolfPoolStatus } from '../golf'

const NOW = new Date('2027-04-11T20:00:00Z')
const LOCK = '2027-04-08T11:00:00Z'

describe('computeGolfPoolStatus', () => {
  const status = (over: Partial<Parameters<typeof computeGolfPoolStatus>[0]>) =>
    computeGolfPoolStatus({ stored: 'draft', tournamentId: 't', entriesEnabled: true, picksLockAt: LOCK, ...over }, NOW)

  it('is a draft until it has a tournament and takes entries', () => {
    expect(status({ tournamentId: null })).toBe('draft')
    expect(status({ entriesEnabled: false, picksLockAt: null })).toBe('draft')
  })
  it('opens with entries on, and locks at the lock time', () => {
    expect(status({ picksLockAt: '2027-04-12T00:00:00Z' })).toBe('open')
    expect(status({})).toBe('locked')
  })
  it('never finishes by itself, and a finished pool stays finished', () => {
    expect(status({ stored: 'locked' })).toBe('locked')
    expect(status({ stored: 'completed' })).toBe('completed')
    expect(status({ stored: 'completed', tournamentId: null })).toBe('completed')
  })
})
