import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { espnSummaryUrl, fetchEspnGameById, mapEspnSummary } from '../espn-game'
import nflFinal from './fixtures/espn-summary-nfl-final.json'
import cfbFinalOt from './fixtures/espn-summary-cfb-final-ot.json'
import ncaabFinal from './fixtures/espn-summary-ncaab-final.json'
import { liveNflReply, nflFinalReply } from './fixtures/espn-summary-live'

// The fixtures are trimmed copies of ESPN's real per-game summary replies (December 2026).
// A live reply is the same shape with the period and clock in `status`; `liveNflReply` builds
// one from the NFL final (Rams 10, Chiefs 17: quarters 0-7-3-0 and 0-9-0-8).
const live = liveNflReply

describe('mapEspnSummary', () => {
  it('reads a final NFL game: teams in ESPN home/away order, every period settled', () => {
    expect(mapEspnSummary(nflFinal, 'nfl')).toEqual({
      espnGameId: '401873096',
      homeTeam: 'Rams',
      awayTeam: 'Chiefs',
      homeScore: 10,
      awayScore: 17,
      q1HomeScore: 0,
      q1AwayScore: 0,
      halftimeHomeScore: 7,
      halftimeAwayScore: 9,
      q3HomeScore: 10,
      q3AwayScore: 9,
      status: 'final',
      canceled: false,
      isHalftime: false,
      // ESPN's final summary carries no period: the periods played stand in
      period: 4,
      clock: null,
      // ESPN's kickoff time (`header.competitions[0].date`), as an ISO instant
      gameTime: '2026-12-04T01:15:00.000Z',
    })
  })

  it('reads the kickoff time, and gives none when ESPN sends no usable date', () => {
    const scheduled = live({ status: 'STATUS_SCHEDULED', quarters: 0 }) as unknown as {
      header: { competitions: Array<Record<string, unknown>> }
    }
    scheduled.header.competitions[0].date = '2027-01-10T21:30Z'
    expect(mapEspnSummary(scheduled, 'nfl')?.gameTime).toBe('2027-01-10T21:30:00.000Z')
    delete scheduled.header.competitions[0].date
    expect(mapEspnSummary(scheduled, 'nfl')?.gameTime).toBeNull()
    scheduled.header.competitions[0].date = 'TBD'
    expect(mapEspnSummary(scheduled, 'nfl')?.gameTime).toBeNull()
  })

  it('names NFL teams by nickname and college teams by their full name', () => {
    // ESPN's summary carries no shortDisplayName: the NFL nickname is the team's `name`
    expect(mapEspnSummary(nflFinal, 'nfl')).toMatchObject({ homeTeam: 'Rams', awayTeam: 'Chiefs' })
    expect(mapEspnSummary(ncaabFinal, 'ncaab')).toMatchObject({ homeTeam: 'Iowa Hawkeyes', awayTeam: 'Indiana Hoosiers' })
    // A shortDisplayName, when ESPN sends one, comes first
    const body = nflFinalReply()
    ;(body.header.competitions[0].competitors[0].team as Record<string, unknown>).shortDisplayName = 'LA Rams'
    expect(mapEspnSummary(body, 'nfl')?.homeTeam).toBe('LA Rams')
    // No nickname either: the full name
    const bare = nflFinalReply()
    delete (bare.header.competitions[0].competitors[0].team as Record<string, unknown>).name
    expect(mapEspnSummary(bare, 'nfl')?.homeTeam).toBe('Los Angeles Rams')
  })

  it('reads a college football final that went to overtime', () => {
    expect(mapEspnSummary(cfbFinalOt, 'cfb')).toMatchObject({
      espnGameId: '401869532',
      homeTeam: 'UTSA Roadrunners',
      awayTeam: 'North Texas Mean Green',
      homeScore: 39,
      awayScore: 38,
      halftimeHomeScore: 14,
      halftimeAwayScore: 10,
      q3HomeScore: 21,
      q3AwayScore: 28,
      status: 'final',
      period: 5,
    })
  })

  it('reads a college basketball final (two halves: period 1 is the first half)', () => {
    expect(mapEspnSummary(ncaabFinal, 'ncaab')).toMatchObject({
      espnGameId: '401921882',
      homeTeam: 'Iowa Hawkeyes',
      awayTeam: 'Indiana Hoosiers',
      homeScore: 71,
      awayScore: 91,
      q1HomeScore: 33,
      q1AwayScore: 47,
      status: 'final',
      period: 2,
    })
  })

  it('during the second quarter has Q1 but no halftime score yet', () => {
    const game = mapEspnSummary(live({ status: 'STATUS_IN_PROGRESS', period: 2, clock: '4:12', quarters: 2 }), 'nfl')
    expect(game).toMatchObject({
      status: 'in_progress',
      homeScore: 7,
      awayScore: 9,
      period: 2,
      clock: '4:12',
      isHalftime: false,
      q1HomeScore: 0,
      q1AwayScore: 0,
      halftimeHomeScore: null,
      halftimeAwayScore: null,
      q3HomeScore: null,
      q3AwayScore: null,
    })
  })

  it('at halftime has the halftime score', () => {
    const game = mapEspnSummary(live({ status: 'STATUS_HALFTIME', period: 2, quarters: 2 }), 'nfl')
    expect(game).toMatchObject({
      status: 'in_progress',
      isHalftime: true,
      halftimeHomeScore: 7,
      halftimeAwayScore: 9,
      q3HomeScore: null,
    })
  })

  it('in the third quarter has the halftime score but not the Q3 score', () => {
    const game = mapEspnSummary(live({ status: 'STATUS_IN_PROGRESS', period: 3, quarters: 3 }), 'nfl')
    expect(game).toMatchObject({ halftimeHomeScore: 7, halftimeAwayScore: 9, q3HomeScore: null, q3AwayScore: null })
  })

  it.each(['STATUS_END_PERIOD', 'STATUS_DELAYED', 'STATUS_SUSPENDED'])(
    'keeps a live game live through %s (never back to scheduled)',
    (status) => {
      expect(mapEspnSummary(live({ status, period: 1, quarters: 1 }), 'nfl')?.status).toBe('in_progress')
    }
  )

  it('falls back to the periods ESPN has listed when a live reply has no period', () => {
    const game = mapEspnSummary(live({ status: 'STATUS_IN_PROGRESS', quarters: 2 }), 'nfl')
    expect(game).toMatchObject({ period: 2, q1HomeScore: 0, halftimeHomeScore: null })
  })

  it('reads a game not yet started as scheduled with no scores', () => {
    const game = mapEspnSummary(live({ status: 'STATUS_SCHEDULED', quarters: 0 }), 'nfl')
    expect(game).toMatchObject({
      status: 'scheduled',
      canceled: false,
      homeScore: null,
      awayScore: null,
      q1HomeScore: null,
      period: null,
    })
  })

  it('reads a postponed game as scheduled and a canceled one as scheduled and canceled', () => {
    expect(mapEspnSummary(live({ status: 'STATUS_POSTPONED', quarters: 0 }), 'nfl')).toMatchObject({
      status: 'scheduled',
      canceled: false,
    })
    expect(mapEspnSummary(live({ status: 'STATUS_CANCELED', quarters: 0 }), 'nfl')).toMatchObject({
      status: 'scheduled',
      canceled: true,
    })
  })

  it('reads a final with a score missing as still being played, so it is asked about again', () => {
    const body = nflFinalReply()
    delete (body.header.competitions[0].competitors[1] as { score?: string }).score
    expect(mapEspnSummary(body, 'nfl')).toMatchObject({ status: 'in_progress', homeScore: 10, awayScore: null })
  })

  it('follows whether ESPN says the game has started when the status is one it does not know', () => {
    const body = nflFinalReply()
    ;(body.header.competitions[0] as Record<string, unknown>).status = { type: { name: 'STATUS_SOMETHING_NEW', state: 'in' } }
    expect(mapEspnSummary(body, 'nfl')).toMatchObject({ status: 'in_progress', homeScore: 10, awayScore: 17 })
  })

  it('names a team ESPN has not filled in yet TBD', () => {
    const body = nflFinalReply()
    body.header.competitions[0].competitors[0].team = { id: '-1', abbreviation: 'TBD', displayName: 'TBD' }
    expect(mapEspnSummary(body, 'nfl')?.homeTeam).toBe('TBD')
  })

  it('reads the scoreboard linescore shape too ({ value, period })', () => {
    const body = nflFinalReply() as unknown as {
      header: { competitions: Array<{ competitors: Array<{ linescores: unknown[] }> }> }
    }
    body.header.competitions[0].competitors[0].linescores = [
      { value: 3, period: 1 },
      { value: 4, period: 2 },
      { value: 3, period: 3 },
      { value: 0, period: 4 },
    ]
    expect(mapEspnSummary(body, 'nfl')).toMatchObject({ q1HomeScore: 3, halftimeHomeScore: 7, q3HomeScore: 10 })
  })

  it('returns null for a reply without a game', () => {
    expect(mapEspnSummary({}, 'nfl')).toBeNull()
    expect(mapEspnSummary(null, 'nfl')).toBeNull()
    expect(mapEspnSummary({ header: { id: '1', competitions: [{ competitors: [] }] } }, 'nfl')).toBeNull()
  })
})

describe('espnSummaryUrl', () => {
  it("asks ESPN's per-game summary for the sport", () => {
    expect(espnSummaryUrl('nfl', '401873096')).toBe(
      'https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=401873096'
    )
    expect(espnSummaryUrl('ncaab', '401921882')).toBe(
      'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event=401921882'
    )
    expect(espnSummaryUrl('cfb', '401869532')).toBe(
      'https://site.api.espn.com/apis/site/v2/sports/football/college-football/summary?event=401869532'
    )
  })
})

describe('fetchEspnGameById', () => {
  const mockFetch = vi.fn()
  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch)
    mockFetch.mockReset()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('fetches the game by id, uncached, with an 8-second timeout', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    mockFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => nflFinal })

    const game = await fetchEspnGameById('nfl', '401873096')

    expect(game?.homeTeam).toBe('Rams')
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe('https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=401873096')
    expect(init).toMatchObject({ cache: 'no-store' })
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(timeout).toHaveBeenCalledWith(8_000)
  })

  it('names the teams in the style of the league it was asked', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ncaabFinal })
    expect(await fetchEspnGameById('ncaab', '401921882')).toMatchObject({ homeTeam: 'Iowa Hawkeyes' })
  })

  it('returns null when ESPN does not know the game', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 404, statusText: 'Not Found', json: async () => ({}) })
    expect(await fetchEspnGameById('nfl', '1')).toBeNull()
  })

  it('returns null when ESPN answers with a different game', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => nflFinal })
    expect(await fetchEspnGameById('nfl', '401000000')).toBeNull()
  })

  it('throws when ESPN fails', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 503, statusText: 'Service Unavailable', json: async () => ({}) })
    await expect(fetchEspnGameById('nfl', '401873096')).rejects.toThrow(/ESPN 503/)
  })
})
