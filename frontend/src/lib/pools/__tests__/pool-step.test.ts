import { describe, it, expect } from 'vitest'
import { ndWeek } from '@/lib/desperation/__tests__/memory-admin'
import type { NdWeek } from '@/lib/desperation/types'
import { POOL_STEPS, STEP_LABEL, bowlStep, desperationStep, drawStep, squaresStep, storedStep } from '../pool-step'

describe('the four words', () => {
  it('are the same for every pool, in order', () => {
    expect(POOL_STEPS.map((s) => STEP_LABEL[s])).toEqual(['Setting up', 'Accepting entries', 'In progress', 'Finished'])
  })

  it('stored status alone: what a pool shows when nothing more is known', () => {
    expect(['draft', 'open', 'locked', 'completed'].map(storedStep)).toEqual(['setup', 'accepting', 'playing', 'finished'])
  })
})

describe('squares', () => {
  const squares = { status: 'draft', numbersLocked: false, hasNames: false }
  it('accepts entries from the first name on the grid until the numbers are locked', () => {
    expect(squaresStep(squares)).toBe('setup')
    expect(squaresStep({ ...squares, hasNames: true })).toBe('accepting')
    expect(squaresStep({ ...squares, hasNames: true, numbersLocked: true })).toBe('playing')
  })
  it('numbers locked counts even when the stored status never caught up, and finished wins', () => {
    expect(squaresStep({ status: 'draft', numbersLocked: true, hasNames: false })).toBe('playing')
    expect(squaresStep({ status: 'completed', numbersLocked: true, hasNames: true })).toBe('finished')
  })
})

describe('bowl buster', () => {
  const now = new Date('2026-12-10T00:00:00Z')
  const lock_at = '2026-12-12T17:00:00Z'
  it('follows its entries, not the stored status, which is open from creation', () => {
    expect(bowlStep({ entries_open: false, lock_at: null }, 'open', now)).toBe('setup')
    expect(bowlStep({ entries_open: false, lock_at }, 'open', now)).toBe('setup')
    expect(bowlStep({ entries_open: true, lock_at }, 'open', now)).toBe('accepting')
    expect(bowlStep({ entries_open: true, lock_at }, 'open', new Date(lock_at))).toBe('playing')
    expect(bowlStep({ entries_open: true, lock_at }, 'completed', new Date('2027-01-20T00:00:00Z'))).toBe('finished')
  })
})

describe('nfl desperation', () => {
  const week = (n: number, start: string, lock: string) => ndWeek(n, { first_kickoff_at: start, lock_at: lock }) as unknown as NdWeek
  const weeks = [
    week(1, '2026-09-10T00:20:00Z', '2026-09-13T17:00:00Z'),
    week(2, '2026-09-18T00:15:00Z', '2026-09-20T17:00:00Z'),
  ]
  const at = (iso: string, status = 'open') => desperationStep(status, weeks, new Date(iso))
  it('accepts entries until Week 1 locks, then is in progress for good', () => {
    expect(at('2026-09-01T00:00:00Z')).toBe('accepting')
    expect(at('2026-09-12T00:00:00Z')).toBe('accepting') // Thursday's game is over, Sunday is not locked
    expect(at('2026-09-13T17:00:00Z')).toBe('playing')
    expect(at('2026-09-30T00:00:00Z')).toBe('playing')
    expect(at('2027-06-01T00:00:00Z')).toBe('playing')
  })
  it('is being set up while it is a draft or has no schedule: the join link turns everyone away', () => {
    expect(at('2026-09-01T00:00:00Z', 'draft')).toBe('setup')
    expect(desperationStep('open', [], new Date('2026-09-01T00:00:00Z'))).toBe('setup')
  })
  it('finished wins', () => {
    expect(at('2026-09-01T00:00:00Z', 'completed')).toBe('finished')
  })
})

describe('blind draw', () => {
  it('accepts entries until the draw, whatever the stored status says', () => {
    expect(drawStep({ status: 'draft', drawCompleted: false, hasEntries: false })).toBe('setup')
    expect(drawStep({ status: 'draft', drawCompleted: false, hasEntries: true })).toBe('accepting')
    // The position draw stores 'open', long after anyone could enter
    expect(drawStep({ status: 'open', drawCompleted: true, hasEntries: true })).toBe('playing')
    expect(drawStep({ status: 'completed', drawCompleted: true, hasEntries: true })).toBe('finished')
  })
})
