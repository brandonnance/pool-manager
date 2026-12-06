import { describe, it, expect } from 'vitest'
import { squaresFormatLabel, squaresEventName } from '../labels'
import { BOWL_SEASON_EVENT_TYPE, isBowlSeason } from '../event-types'

describe('bowl season event type', () => {
  it('rides on the already-allowed "custom" value', () => {
    expect(BOWL_SEASON_EVENT_TYPE).toBe('custom')
  })

  it('recognises only that value', () => {
    expect(isBowlSeason('custom')).toBe(true)
    expect(isBowlSeason('nfl_playoffs')).toBe(false)
    expect(isBowlSeason('march_madness')).toBe(false)
    expect(isBowlSeason('single_game')).toBe(false)
    expect(isBowlSeason(null)).toBe(false)
    expect(isBowlSeason(undefined)).toBe(false)
  })
})

describe('squaresFormatLabel', () => {
  it('names each kind of pool', () => {
    expect(squaresFormatLabel({ mode: 'single_game', event_type: 'single_game' })).toBe('Single-game squares')
    expect(squaresFormatLabel({ mode: 'full_playoff', event_type: 'march_madness' })).toBe('March Madness squares')
    expect(squaresFormatLabel({ mode: 'full_playoff', event_type: 'nfl_playoffs' })).toBe('NFL playoff squares')
    expect(squaresFormatLabel({ mode: 'full_playoff', event_type: 'custom' })).toBe('Bowl season squares')
  })

  it('keeps old pools with no event type on the NFL label', () => {
    expect(squaresFormatLabel({ mode: 'full_playoff', event_type: null })).toBe('NFL playoff squares')
  })
})

describe('squaresEventName', () => {
  it('names the event for the settings card', () => {
    expect(squaresEventName({ mode: 'single_game', event_type: 'single_game' })).toBe('Single Game')
    expect(squaresEventName({ mode: 'full_playoff', event_type: 'march_madness' })).toBe('March Madness')
    expect(squaresEventName({ mode: 'full_playoff', event_type: 'nfl_playoffs' })).toBe('NFL Playoffs')
    expect(squaresEventName({ mode: 'full_playoff', event_type: 'custom' })).toBe('Bowl Season')
    expect(squaresEventName({ mode: 'full_playoff', event_type: null })).toBe('NFL Playoffs')
  })
})
