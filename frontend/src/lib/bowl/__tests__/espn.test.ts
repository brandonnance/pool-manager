import { describe, it, expect } from 'vitest'
import { postseasonUrl, mapBowlEvent, extractSeeds, type MappedBowlGame } from '../espn'
import fx25 from './fixtures/espn-postseason-2025-final.json'
import fx26 from './fixtures/espn-postseason-2026-tbd.json'

const y25 = (fx25.events as unknown[]).map(mapBowlEvent).filter(Boolean) as MappedBowlGame[]
const y26 = (fx26.events as unknown[]).map(mapBowlEvent).filter(Boolean) as MappedBowlGame[]
const count = (gs: MappedBowlGame[], r: string) => gs.filter(g => g.round === r).length

describe('bowl ESPN mapping', () => {
  it('url', () => expect(postseasonUrl(2026)).toBe(
    'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?seasontype=3&dates=2026&groups=80&limit=200'))

  it('2025: rounds', () => {
    expect(y25).toHaveLength(46)
    expect([count(y25, 'bowl'), count(y25, 'r1'), count(y25, 'qf'), count(y25, 'sf'), count(y25, 'final')]).toEqual([35, 4, 4, 2, 1])
  })

  it('2025: a finished first-round game', () => {
    const g = y25.find(g => g.espn_event_id === '401779840')!
    expect(g).toMatchObject({ round: 'r1', name: 'First Round', status: 'final', home_score: 24, away_score: 34, canceled: false })
    expect(g.home_team).toMatchObject({ id: '201', abbr: 'OU', rank: 8 })
    expect(g.away_team).toMatchObject({ id: '333', abbr: 'ALA', rank: 9 })
  })

  it('2025: names', () => {
    expect(y25.find(g => g.espn_event_id === '401769072')!.name).toBe('Rose Bowl')
    expect(y25.find(g => g.espn_event_id === '401769075')!.name).toBe('Vrbo Fiesta Bowl')
    expect(y25.find(g => g.espn_event_id === '401769076')!.name).toBe('National Championship')
    expect(y25.find(g => g.espn_event_id === '401778319')!.name).toBe('Pop-Tarts Bowl')
  })

  it('2025: seeds', () => {
    const s = extractSeeds(y25)
    expect(Object.fromEntries(Object.entries(s).map(([k, t]) => [k, t!.abbr]))).toEqual(
      { 1: 'IU', 2: 'OSU', 3: 'UGA', 4: 'TTU', 5: 'ORE', 6: 'MISS', 7: 'TA&M', 8: 'OU', 9: 'ALA', 10: 'MIA', 11: 'TULN', 12: 'JMU' })
  })

  it('2026 before selection', () => {
    expect(y26).toHaveLength(48)
    expect(count(y26, 'bowl')).toBe(37)
    expect(extractSeeds(y26)).toEqual({})
    const hawaii = y26.find(g => g.espn_event_id === '401874416')!
    expect(hawaii.home_team).toMatchObject({ abbr: 'UNLV' })
    expect(hawaii.away_team).toBeNull()
    expect(y26.find(g => g.espn_event_id === '401874320')!.kickoff_tbd).toBe(true)
    expect(y26.find(g => g.espn_event_id === '401874295')!.kickoff_tbd).toBe(false)
    expect(y26.every(g => g.home_score === null && g.status === 'scheduled')).toBe(true)
    expect([...y26].sort((a, b) => a.kickoff_at.localeCompare(b.kickoff_at))[0])
      .toMatchObject({ espn_event_id: '401874421', kickoff_at: '2026-12-12T17:00:00.000Z' })
  })

  it('junk input', () => {
    expect(mapBowlEvent({})).toBeNull()
    expect(mapBowlEvent(null)).toBeNull()
  })
})
