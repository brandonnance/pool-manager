import { describe, expect, it } from 'vitest'
import { keptBecause, type AccountHold } from '../kept-because'

const hold = (kind: string, name: string | null = null): AccountHold => ({ user_id: 'u', kind, name })

describe('keptBecause', () => {
  it('is null for an account with nothing attached', () => {
    expect(keptBecause([])).toBeNull()
  })

  it('names what they run', () => {
    expect(keptBecause([hold('runs', 'Office Org'), hold('runs', 'Fall Pool')])).toBe('Runs Office Org and Fall Pool.')
  })

  it('counts the rest when they run a lot', () => {
    expect(keptBecause(['A', 'B', 'C', 'D', 'E'].map((n) => hold('runs', n)))).toBe('Runs A, B, C and 2 more.')
  })

  it('says a pool they run once, not again for having set it up', () => {
    expect(keptBecause([hold('ran', 'Farmers'), hold('runs', 'Farmers')])).toBe('Runs Farmers.')
  })

  it('gives every other reason too, so taking one away holds no surprise', () => {
    expect(keptBecause([hold('settings'), hold('entry', '2027 Blind Draw'), hold('ran', 'Old Pool'), hold('runs', 'Farmers')]))
      .toBe('Runs Farmers. Has an entry in 2027 Blind Draw. Helped set up Old Pool. Changed the site settings.')
  })

  it('never lets a reason it has no words for pass as nothing attached', () => {
    expect(keptBecause([hold('something_new', 'X')])).toBe('Something is attached to this account.')
  })
})
