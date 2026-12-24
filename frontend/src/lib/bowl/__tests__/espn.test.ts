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
  describe('synthetic odds and status', () => {
    type Ev = { id: string; competitions: Array<Record<string, unknown> & { status: Record<string, unknown>; competitors: Array<Record<string, unknown>> }> }
    const clone = (fx: { events: unknown[] }, id: string): Ev =>
      structuredClone((fx.events as Ev[]).find(e => e.id === id)!)
    const ev26 = () => clone(fx26, '401874295')
    const withStatus = (e: Ev, name: string) => {
      e.competitions[0].status.type = { name }
      return e
    }
    const mapOk = (e: unknown) => mapBowlEvent(e)!

    it('odds present are trimmed', () => {
      const e = ev26()
      e.competitions[0].odds = [{ provider: { name: 'DraftKings' }, details: ' MIA -3 ' }]
      expect(mapOk(e)).toMatchObject({ odds_details: 'MIA -3', odds_provider: 'DraftKings' })
    })

    it('odds absent, empty or blank map to null', () => {
      const a = ev26()
      a.competitions[0].odds = []
      expect(mapOk(a)).toMatchObject({ odds_details: null, odds_provider: null })
      const b = ev26()
      b.competitions[0].odds = [{ provider: {} }]
      expect(mapOk(b)).toMatchObject({ odds_details: null, odds_provider: null })
      const c = ev26()
      c.competitions[0].odds = [{ provider: { name: 'DraftKings' }, details: '   ' }]
      expect(mapOk(c).odds_details).toBeNull()
    })

    it('canceled maps to scheduled + canceled with null scores', () => {
      const g = mapOk(withStatus(ev26(), 'STATUS_CANCELED'))
      expect(g).toMatchObject({ status: 'scheduled', canceled: true, home_score: null, away_score: null })
    })

    it('postponed maps to scheduled, not canceled', () => {
      expect(mapOk(withStatus(ev26(), 'STATUS_POSTPONED'))).toMatchObject({ status: 'scheduled', canceled: false })
    })

    it('in progress carries scores, period and clock', () => {
      const e = withStatus(clone(fx25, '401779840'), 'STATUS_IN_PROGRESS')
      e.competitions[0].status.period = 3
      e.competitions[0].status.displayClock = '7:42'
      const g = mapOk(e)
      expect(g.status).toBe('in_progress')
      expect(typeof g.home_score).toBe('number')
      expect(typeof g.away_score).toBe('number')
      expect(g).toMatchObject({ period: 3, clock: '7:42' })
    })

    it('a final with a score missing is still being played: its result is not known', () => {
      const e = withStatus(clone(fx25, '401779840'), 'STATUS_FINAL')
      delete e.competitions[0].competitors[1].score
      expect(mapOk(e).status).toBe('in_progress')
    })

    it('a status it does not know follows whether ESPN says the game has started', () => {
      const e = clone(fx25, '401779840')
      e.competitions[0].status.type = { name: 'STATUS_SOMETHING_NEW', state: 'in' }
      expect(mapOk(e)).toMatchObject({ status: 'in_progress', home_score: 24 })
    })

    it('scheduled ignores placeholder scores', () => {
      const e = withStatus(ev26(), 'STATUS_SCHEDULED')
      for (const c of e.competitions[0].competitors) c.score = '0'
      expect(mapOk(e)).toMatchObject({ status: 'scheduled', home_score: null, away_score: null })
    })
  })
})
