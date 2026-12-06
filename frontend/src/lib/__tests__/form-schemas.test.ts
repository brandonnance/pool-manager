import { describe, it, expect } from 'vitest'
import { createPoolSchema } from '../form-schemas'

const base = {
  name: 'Bowl Season Squares',
  seasonLabel: '',
  poolType: 'squares' as const,
  reverseScoring: true,
  scoringMode: 'quarter' as const,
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
