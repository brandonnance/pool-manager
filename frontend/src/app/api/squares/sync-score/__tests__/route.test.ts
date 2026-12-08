import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import nflFinal from '@/lib/squares/__tests__/fixtures/espn-summary-nfl-final.json'
import { liveNflReply } from '@/lib/squares/__tests__/fixtures/espn-summary-live'

const GAME_ID = '11111111-1111-4111-8111-111111111111'
const SQ_POOL_ID = '22222222-2222-4222-8222-222222222222'
const POOL_ID = '33333333-3333-4333-8333-333333333333'
const ORG_ID = '44444444-4444-4444-8444-444444444444'
const USER_ID = '55555555-5555-4555-8555-555555555555'

type Row = Record<string, unknown>

// A small fake of the signed-in server client: rows per table, filtered by .eq()
let user: { id: string } | null
let tables: Record<string, Row[]>

function fakeClient() {
  return {
    auth: { getUser: async () => ({ data: { user } }) },
    from: (table: string) => {
      const filters: Array<[string, unknown]> = []
      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => {
          filters.push([column, value])
          return builder
        },
        maybeSingle: async () => ({
          data: (tables[table] ?? []).find((row) => filters.every(([c, v]) => row[c] === v)) ?? null,
          error: null,
        }),
      }
      return builder
    },
  }
}

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => fakeClient()) }))

import { GET } from '../route'

const mockFetch = vi.fn()

beforeEach(() => {
  vi.stubGlobal('fetch', mockFetch)
  mockFetch.mockReset()
  user = { id: USER_ID }
  tables = {
    sq_games: [{ id: GAME_ID, sq_pool_id: SQ_POOL_ID, espn_game_id: '401873096' }],
    sq_pools: [{ id: SQ_POOL_ID, pool_id: POOL_ID, event_type: 'nfl_playoffs', mode: 'full_playoff' }],
    pools: [{ id: POOL_ID, org_id: ORG_ID, status: 'open' }],
    profiles: [{ id: USER_ID, is_super_admin: false }],
    org_memberships: [{ org_id: ORG_ID, user_id: USER_ID, role: 'member' }],
    pool_memberships: [{ pool_id: POOL_ID, user_id: USER_ID, role: 'commissioner', status: 'approved' }],
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const get = (query: string) => GET(new NextRequest(`http://localhost:3000/api/squares/sync-score${query}`))

function espnReplies(body: unknown) {
  mockFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => body })
}

const liveNfl = (status: string, period: number, quarters: number) =>
  liveNflReply({ status, period, clock: '4:12', quarters })

describe('GET /api/squares/sync-score: who may ask', () => {
  it('needs a squares game id', async () => {
    expect((await get('')).status).toBe(400)
    expect((await get('?espnGameId=401873096')).status).toBe(400)
    expect((await get('?sqGameId=not-a-uuid')).status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('answers 404 for a game that does not exist', async () => {
    const response = await get(`?sqGameId=${GAME_ID.replace('1111', '9999')}`)
    expect(response.status).toBe(404)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('answers 401 when signed out, without asking ESPN', async () => {
    user = null
    const response = await get(`?sqGameId=${GAME_ID}`)
    expect(response.status).toBe(401)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('answers 403 to a member who is not a commissioner, without asking ESPN', async () => {
    tables.pool_memberships = [{ pool_id: POOL_ID, user_id: USER_ID, role: 'member', status: 'approved' }]
    const response = await get(`?sqGameId=${GAME_ID}`)
    expect(response.status).toBe(403)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('answers 403 to a commissioner whose membership is still pending', async () => {
    tables.pool_memberships = [{ pool_id: POOL_ID, user_id: USER_ID, role: 'commissioner', status: 'pending' }]
    expect((await get(`?sqGameId=${GAME_ID}`)).status).toBe(403)
  })

  it('lets an org admin sync', async () => {
    tables.pool_memberships = []
    tables.org_memberships = [{ org_id: ORG_ID, user_id: USER_ID, role: 'admin' }]
    espnReplies(nflFinal)
    expect((await get(`?sqGameId=${GAME_ID}`)).status).toBe(200)
  })

  it('says so when the game has no ESPN id', async () => {
    tables.sq_games = [{ id: GAME_ID, sq_pool_id: SQ_POOL_ID, espn_game_id: null }]
    const response = await get(`?sqGameId=${GAME_ID}`)
    expect(response.status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe('GET /api/squares/sync-score: the ESPN lookup', () => {
  it("asks ESPN for the game row's own ESPN id, not one from the request", async () => {
    espnReplies(nflFinal)
    await get(`?sqGameId=${GAME_ID}&espnGameId=999`)
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe('https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=401873096')
    expect(init).toMatchObject({ cache: 'no-store' })
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it.each([
    ['ncaab', 'basketball/mens-college-basketball'],
    ['cfb', 'football/college-football'],
  ])('asks the %s summary when that sport is sent', async (sport, path) => {
    espnReplies({})
    await get(`?sqGameId=${GAME_ID}&sport=${sport}`)
    expect(mockFetch.mock.calls[0][0]).toBe(`https://site.api.espn.com/apis/site/v2/sports/${path}/summary?event=401873096`)
  })

  it('answers 502 when ESPN fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500, statusText: 'Internal Server Error', json: async () => ({}) })
    const response = await get(`?sqGameId=${GAME_ID}`)
    expect(response.status).toBe(502)
    expect((await response.json()).error).toBe('Failed to fetch from ESPN API')
  })

  it('answers 502 when ESPN does not answer in time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockFetch.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
    expect((await get(`?sqGameId=${GAME_ID}`)).status).toBe(502)
  })

  it('answers 404 when ESPN does not know the game', async () => {
    espnReplies({})
    const response = await get(`?sqGameId=${GAME_ID}`)
    expect(response.status).toBe(404)
    expect((await response.json()).error).toBe('Game 401873096 not found in ESPN data')
  })

  it('returns a final game with its teams in ESPN order and every period score', async () => {
    espnReplies(nflFinal)
    const response = await get(`?sqGameId=${GAME_ID}`)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      success: true,
      espnGameId: '401873096',
      homeTeam: 'Los Angeles Rams',
      awayTeam: 'Kansas City Chiefs',
      homeScore: 10,
      awayScore: 17,
      status: 'final',
      q1HomeScore: 0,
      halftimeHomeScore: 7,
      halftimeAwayScore: 9,
      q3HomeScore: 10,
      q3AwayScore: 9,
    })
  })

  it('returns no halftime score during the second quarter', async () => {
    espnReplies(liveNfl('STATUS_IN_PROGRESS', 2, 2))
    const data = await (await get(`?sqGameId=${GAME_ID}`)).json()
    expect(data).toMatchObject({
      status: 'in_progress',
      period: 2,
      clock: '4:12',
      isHalftime: false,
      q1HomeScore: 0,
      halftimeHomeScore: null,
      halftimeAwayScore: null,
    })
  })

  it('returns the halftime score at halftime', async () => {
    espnReplies(liveNfl('STATUS_HALFTIME', 2, 2))
    const data = await (await get(`?sqGameId=${GAME_ID}`)).json()
    expect(data).toMatchObject({ status: 'in_progress', isHalftime: true, halftimeHomeScore: 7, halftimeAwayScore: 9 })
  })

  it('keeps a game between quarters in progress', async () => {
    espnReplies(liveNfl('STATUS_END_PERIOD', 1, 1))
    const data = await (await get(`?sqGameId=${GAME_ID}`)).json()
    expect(data.status).toBe('in_progress')
  })
})
