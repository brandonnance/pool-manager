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
  })

  const college = { mode: 'full_playoff', event_type: 'custom' }
  const g = (round: string, included = true) => ({ round, included })

  it('calls a college pool whose only games are playoff games a College Football Playoff pool', () => {
    expect(squaresFormatLabel(college, [g('cfp_r1'), g('cfp_final')])).toBe('College Football Playoff squares')
    expect(squaresFormatLabel(college, [g('cfb_bowl', false), g('cfp_final')])).toBe('College Football Playoff squares')
  })

  it('calls a college pool that counts a bowl a bowl-season pool', () => {
    expect(squaresFormatLabel(college, [g('cfb_bowl'), g('cfp_final')])).toBe('Bowl season squares')
  })

  it('does not promise bowls or the playoff before a college pool has games', () => {
    expect(squaresFormatLabel(college)).toBe('College football squares')
    expect(squaresFormatLabel(college, [])).toBe('College football squares')
  })

  it('ignores the games of every other kind of pool', () => {
    expect(squaresFormatLabel({ mode: 'full_playoff', event_type: 'nfl_playoffs' }, [g('cfp_final')])).toBe('NFL playoff squares')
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
    expect(squaresEventName({ mode: 'full_playoff', event_type: 'custom' })).toBe('College Football Postseason')
    expect(squaresEventName({ mode: 'full_playoff', event_type: 'custom' }, [{ round: 'cfp_final' }])).toBe('College Football Playoff')
    expect(squaresEventName({ mode: 'full_playoff', event_type: 'custom' }, [{ round: 'cfb_bowl' }])).toBe('Bowl Season')
    expect(squaresEventName({ mode: 'full_playoff', event_type: null })).toBe('NFL Playoffs')
  })
})
