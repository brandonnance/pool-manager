import { describe, it, expect } from 'vitest'
import { linksGamesToEspnById, refreshesScoresOnView } from '../event-types'

describe('linksGamesToEspnById', () => {
  it('is true for NFL playoffs and March Madness pools', () => {
    expect(linksGamesToEspnById({ mode: 'full_playoff', event_type: 'nfl_playoffs' })).toBe(true)
    expect(linksGamesToEspnById({ mode: 'full_playoff', event_type: 'march_madness' })).toBe(true)
  })

  it('is false for College Football, a single-game pool (by its mode, whatever its event type) and anything else', () => {
    expect(linksGamesToEspnById({ mode: 'full_playoff', event_type: 'custom' })).toBe(false)
    expect(linksGamesToEspnById({ mode: 'single_game', event_type: 'single_game' })).toBe(false)
    expect(linksGamesToEspnById({ mode: 'single_game', event_type: 'nfl_playoffs' })).toBe(false)
    expect(linksGamesToEspnById({ mode: 'full_playoff', event_type: null })).toBe(false)
  })
})

describe('refreshesScoresOnView', () => {
  it('refreshes College Football, NFL playoffs and March Madness pools while they run', () => {
    for (const event_type of ['custom', 'nfl_playoffs', 'march_madness']) {
      expect(refreshesScoresOnView({ mode: 'full_playoff', event_type }, 'open')).toBe(true)
      expect(refreshesScoresOnView({ mode: 'full_playoff', event_type }, 'locked')).toBe(true)
    }
  })

  it('never refreshes a completed pool', () => {
    expect(refreshesScoresOnView({ mode: 'full_playoff', event_type: 'nfl_playoffs' }, 'completed')).toBe(false)
    expect(refreshesScoresOnView({ mode: 'full_playoff', event_type: 'custom' }, 'completed')).toBe(false)
  })

  it('never refreshes a single-game pool, whatever its event type says', () => {
    expect(refreshesScoresOnView({ mode: 'single_game', event_type: 'single_game' }, 'open')).toBe(false)
    expect(refreshesScoresOnView({ mode: 'single_game', event_type: 'nfl_playoffs' }, 'open')).toBe(false)
  })
})
