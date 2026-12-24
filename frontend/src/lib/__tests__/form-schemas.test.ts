import { describe, it, expect } from 'vitest'
import { createPoolSchema } from '../form-schemas'

const base = {
  name: 'Bowl Season Squares',
  poolType: 'squares' as const,
  reverseScoring: true,
  winMoments: ['final'] as const,
  everyScore: false,
  gridSize: 10 as const,
  gameName: '',
  homeTeam: '',
  awayTeam: '',
  publicSlug: 'bowl-season-squares',
}

describe('createPoolSchema squares event type', () => {
  it.each(['nfl_playoffs', 'march_madness', 'single_game', 'custom'])('accepts %s', (squaresEventType) => {
    expect(createPoolSchema.safeParse({ ...base, squaresEventType }).success).toBe(true)
  })

  it('rejects an event type the database would refuse', () => {
    expect(createPoolSchema.safeParse({ ...base, squaresEventType: 'bowl_season' }).success).toBe(false)
  })
})

describe('createPoolSchema grid size', () => {
  it.each([[5, true], [10, true], [6, false], ['5', false]])('%s: %s', (gridSize, ok) => {
    expect(createPoolSchema.safeParse({ ...base, squaresEventType: 'nfl_playoffs', gridSize }).success).toBe(ok)
  })
})

describe('createPoolSchema link', () => {
  const squares = { ...base, squaresEventType: 'nfl_playoffs' as const }
  it('says in plain words what is wrong with a link', () => {
    const short = createPoolSchema.safeParse({ ...squares, publicSlug: 'ab' })
    expect(short.success ? '' : short.error.issues[0].message).toBe('A link needs at least 3 letters or numbers.')
    const odd = createPoolSchema.safeParse({ ...squares, publicSlug: 'Big Pool' })
    expect(odd.success ? '' : odd.error.issues[0].message).toBe('A link can use only small letters, numbers and dashes.')
  })

  it('has no season label', () => {
    expect(Object.keys(createPoolSchema.shape)).not.toContain('seasonLabel')
  })
})
