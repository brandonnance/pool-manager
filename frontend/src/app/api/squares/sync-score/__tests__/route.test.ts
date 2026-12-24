import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import nflFinal from '@/lib/squares/__tests__/fixtures/espn-summary-nfl-final.json'
import ncaabFinal from '@/lib/squares/__tests__/fixtures/espn-summary-ncaab-final.json'
import { liveNflReply, nflFinalReply } from '@/lib/squares/__tests__/fixtures/espn-summary-live'

const GAME_ID = '11111111-1111-4111-8111-111111111111'
const SQ_POOL_ID = '22222222-2222-4222-8222-222222222222'
const POOL_ID = '33333333-3333-4333-8333-333333333333'
const ORG_ID = '44444444-4444-4444-8444-444444444444'
const USER_ID = '55555555-5555-4555-8555-555555555555'
// A second pool in the same org: its commissioner has no say over GAME_ID's pool
const OTHER_SQ_POOL_ID = '66666666-6666-4666-8666-666666666666'
const OTHER_POOL_ID = '77777777-7777-4777-8777-777777777777'
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

type Row = Record<string, unknown>

// A small fake of the signed-in server client: rows per table, filtered by .eq();
// writes (updates and the winners RPC) are recorded
let user: { id: string } | null
let tables: Record<string, Row[]>
let writes: Array<{ kind: 'update' | 'rpc'; target: string; args: unknown; by: 'person' | 'site' }>

function fakeClient(by: 'person' | 'site') {
  return {
    auth: { getUser: async () => ({ data: { user } }) },
    from: (table: string) => {
      const filters: Array<[string, unknown]> = []
      const rows = () => (tables[table] ?? []).filter((row) => filters.every(([c, v]) => row[c] === v))
      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => {
          filters.push([column, value])
          return builder
        },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (resolve: (value: { data: Row[]; error: null }) => unknown) => resolve({ data: rows(), error: null }),
        update: (values: unknown) => ({
          eq: async () => {
            writes.push({ kind: 'update', target: table, args: values, by })
            return { error: null }
          },
        }),
      }
      return builder
    },
    rpc: async (name: string, args: unknown) => {
      writes.push({ kind: 'rpc', target: name, args, by })
      return { error: null }
    },
  }
}

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => fakeClient('person')) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn((options?: { actor: string }) => fakeClient(options ? 'person' : 'site')) }))

import { POST } from '../route'

const mockFetch = vi.fn()

beforeEach(() => {
  vi.stubGlobal('fetch', mockFetch)
  mockFetch.mockReset()
  user = { id: USER_ID }
  writes = []
  tables = {
    sq_games: [{ id: GAME_ID, sq_pool_id: SQ_POOL_ID, espn_game_id: '401873096', pays_halftime: false }],
    sq_pools: [
      {
        id: SQ_POOL_ID,
        pool_id: POOL_ID,
        event_type: 'nfl_playoffs',
        mode: 'full_playoff',
        numbers_locked: true,
        row_numbers: DIGITS,
        col_numbers: DIGITS,
        grid_size: 10,
        reverse_scoring: false,
      },
    ],
    sq_squares: DIGITS.flatMap((r) =>
      DIGITS.map((c) => ({ id: `sq-${r}-${c}`, sq_pool_id: SQ_POOL_ID, row_index: r, col_index: c, participant_name: `P${r}${c}` }))
    ),
    sq_winners: [],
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

const post = (body: unknown) =>
  POST(
    new NextRequest('http://localhost:3000/api/squares/sync-score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  )
const gameUpdate = () => writes.find((w) => w.kind === 'update' && w.target === 'sq_games')?.args as Row | undefined
const winnersWritten = () =>
  (writes.find((w) => w.target === 'replace_sq_game_winners')?.args as
    | { p_winners: Array<{ square_id: string; win_type: string }> }
    | undefined)?.p_winners.map((w) => [w.win_type, w.square_id])

function espnReplies(body: unknown) {
  mockFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => body })
}

const liveNfl = (status: string, period: number, quarters: number) =>
  liveNflReply({ status, period, clock: '4:12', quarters })

describe('POST /api/squares/sync-score: who may ask', () => {
  it('needs a squares game id', async () => {
    expect((await post({})).status).toBe(400)
    expect((await post({ espnGameId: '401873096' })).status).toBe(400)
    expect((await post({ sqGameId: 'not-a-uuid' })).status).toBe(400)
    expect((await post('not json')).status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('answers 404 for a game that does not exist', async () => {
    const response = await post({ sqGameId: GAME_ID.replace('1111', '9999') })
    expect(response.status).toBe(404)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('answers 401 when signed out, without asking ESPN or writing', async () => {
    user = null
    const response = await post({ sqGameId: GAME_ID })
    expect(response.status).toBe(401)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  it('answers 403 to a member who is not a commissioner, without asking ESPN or writing', async () => {
    tables.pool_memberships = [{ pool_id: POOL_ID, user_id: USER_ID, role: 'member', status: 'approved' }]
    const response = await post({ sqGameId: GAME_ID })
    expect(response.status).toBe(403)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  it('answers 403 to a commissioner whose membership is still pending', async () => {
    tables.pool_memberships = [{ pool_id: POOL_ID, user_id: USER_ID, role: 'commissioner', status: 'pending' }]
    expect((await post({ sqGameId: GAME_ID })).status).toBe(403)
  })

  it('keeps a finished game as it is when ESPN\'s reply has no score for it', async () => {
    Object.assign(tables.sq_games[0], { status: 'final', home_score: 10, away_score: 17 })
    const body = nflFinalReply()
    delete (body.header.competitions[0].competitors[1] as { score?: string }).score
    espnReplies(body)
    const response = await post({ sqGameId: GAME_ID })
    expect(response.status).toBe(502)
    expect((await response.json()).error).toBe("ESPN has no score for this game right now. Nothing was changed.")
    expect(writes).toEqual([])
  })

  it('saves as the site, so the change history never says the commissioner typed ESPN\'s score', async () => {
    espnReplies(nflFinal)
    expect((await post({ sqGameId: GAME_ID })).status).toBe(200)
    expect(writes.map((w) => [w.target, w.by])).toEqual([['replace_sq_game_winners', 'site'], ['sq_games', 'site']])
  })

  it('lets an org admin sync', async () => {
    tables.pool_memberships = []
    tables.org_memberships = [{ org_id: ORG_ID, user_id: USER_ID, role: 'admin' }]
    espnReplies(nflFinal)
    expect((await post({ sqGameId: GAME_ID })).status).toBe(200)
  })

  it('lets a super admin who is not a member of the pool or its org sync', async () => {
    tables.pool_memberships = []
    tables.org_memberships = []
    tables.profiles = [{ id: USER_ID, is_super_admin: true }]
    espnReplies(nflFinal)
    expect((await post({ sqGameId: GAME_ID })).status).toBe(200)
    expect(gameUpdate()).toMatchObject({ status: 'final' })
  })

  it("answers 403 to a commissioner of another pool, without asking ESPN or writing", async () => {
    tables.sq_pools.push({ ...tables.sq_pools[0], id: OTHER_SQ_POOL_ID, pool_id: OTHER_POOL_ID })
    tables.pools.push({ id: OTHER_POOL_ID, org_id: ORG_ID, status: 'open' })
    tables.pool_memberships = [{ pool_id: OTHER_POOL_ID, user_id: USER_ID, role: 'commissioner', status: 'approved' }]
    const response = await post({ sqGameId: GAME_ID, sqPoolId: OTHER_SQ_POOL_ID, poolId: OTHER_POOL_ID })
    expect(response.status).toBe(403)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  it('says so when the game has no ESPN id', async () => {
    tables.sq_games = [{ id: GAME_ID, sq_pool_id: SQ_POOL_ID, espn_game_id: null, pays_halftime: false }]
    const response = await post({ sqGameId: GAME_ID })
    expect(response.status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe('POST /api/squares/sync-score: the ESPN lookup', () => {
  it("asks ESPN for the game row's own ESPN id, not one from the request", async () => {
    espnReplies(nflFinal)
    await post({ sqGameId: GAME_ID, espnGameId: '999' })
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe('https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=401873096')
    expect(init).toMatchObject({ cache: 'no-store' })
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it("asks the league of the pool's event type (march_madness), whatever sport is sent", async () => {
    tables.sq_pools[0].event_type = 'march_madness'
    espnReplies({})
    await post({ sqGameId: GAME_ID, sport: 'nfl' })
    expect(mockFetch.mock.calls[0][0]).toBe(
      'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event=401873096'
    )
  })

  it('refuses a College Football game (it follows its own refresh), without asking ESPN or writing', async () => {
    tables.sq_pools[0].event_type = 'custom'
    const response = await post({ sqGameId: GAME_ID })
    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe("This pool's games are not synced from ESPN one by one.")
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  it('refuses a single-game pool, whatever its event type says, without asking ESPN or writing', async () => {
    tables.sq_pools[0] = { ...tables.sq_pools[0], event_type: 'single_game', mode: 'single_game' }
    expect((await post({ sqGameId: GAME_ID })).status).toBe(400)
    tables.sq_pools[0].event_type = 'nfl_playoffs'
    expect((await post({ sqGameId: GAME_ID })).status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  it('answers 502 when ESPN fails, and writes nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500, statusText: 'Internal Server Error', json: async () => ({}) })
    const response = await post({ sqGameId: GAME_ID })
    expect(response.status).toBe(502)
    expect((await response.json()).error).toBe('Failed to fetch from ESPN API')
    expect(writes).toEqual([])
  })

  it('answers 502 when ESPN does not answer in time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockFetch.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
    expect((await post({ sqGameId: GAME_ID })).status).toBe(502)
  })

  it('answers 404 when ESPN does not know the game', async () => {
    espnReplies({})
    const response = await post({ sqGameId: GAME_ID })
    expect(response.status).toBe(404)
    expect((await response.json()).error).toBe('Game 401873096 not found in ESPN data')
  })
})

describe('POST /api/squares/sync-score: saving the score', () => {
  it('saves a final game with every period score and records its winner', async () => {
    espnReplies(nflFinal)
    const response = await post({ sqGameId: GAME_ID })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true, status: 'final', final: true })
    expect(gameUpdate()).toMatchObject({
      status: 'final',
      home_score: 10,
      away_score: 17,
      q1_home_score: 0,
      q1_away_score: 0,
      q3_home_score: 10,
      q3_away_score: 9,
    })
    // home 10 is the row digit 0, away 17 the column digit 7
    expect(winnersWritten()).toEqual([['normal', 'sq-0-7']])
  })

  it('saves the score but records no winner while numbers are not locked', async () => {
    tables.sq_pools[0] = { ...tables.sq_pools[0], numbers_locked: false, row_numbers: null, col_numbers: null }
    espnReplies(nflFinal)
    expect((await post({ sqGameId: GAME_ID })).status).toBe(200)
    expect(gameUpdate()).toMatchObject({ status: 'final', home_score: 10, away_score: 17 })
    expect(winnersWritten()).toBeUndefined()
  })

  it('saves no halftime score during the second quarter', async () => {
    tables.sq_games[0].pays_halftime = true
    espnReplies(liveNfl('STATUS_IN_PROGRESS', 2, 2))
    expect(await (await post({ sqGameId: GAME_ID })).json()).toMatchObject({ status: 'in_progress', final: false })
    expect(gameUpdate()).toMatchObject({ status: 'in_progress', current_period: 2, current_clock: '4:12', q1_home_score: 0 })
    expect(gameUpdate()).not.toHaveProperty('halftime_home_score')
    expect(winnersWritten()).toBeUndefined()
  })

  it('saves the halftime score and its winner at halftime', async () => {
    tables.sq_games[0].pays_halftime = true
    espnReplies(liveNfl('STATUS_HALFTIME', 2, 2))
    await post({ sqGameId: GAME_ID })
    expect(gameUpdate()).toMatchObject({ status: 'in_progress', halftime_home_score: 7, halftime_away_score: 9 })
    expect(winnersWritten()).toEqual([['halftime', 'sq-7-9']])
  })

  it('keeps a game between quarters in progress', async () => {
    espnReplies(liveNfl('STATUS_END_PERIOD', 1, 1))
    await post({ sqGameId: GAME_ID })
    expect(gameUpdate()?.status).toBe('in_progress')
  })

  it('writes only ESPN\'s teams and kickoff time when ESPN says the game has not started', async () => {
    espnReplies(liveNfl('STATUS_SCHEDULED', 0, 0))
    expect(await (await post({ sqGameId: GAME_ID })).json()).toMatchObject({ success: true, status: 'scheduled' })
    expect(writes).toEqual([
      {
        by: 'site',
        kind: 'update',
        target: 'sq_games',
        args: { home_team: 'Rams', away_team: 'Chiefs', game_time: '2026-12-04T01:15:00.000Z' },
      },
    ])
  })

  it('corrects teams typed the other way round in the same write as the scores', async () => {
    tables.sq_games[0] = { ...tables.sq_games[0], home_team: 'Chiefs', away_team: 'Rams' }
    espnReplies(nflFinal)
    await post({ sqGameId: GAME_ID })
    expect(writes.filter((w) => w.kind === 'update')).toHaveLength(1)
    // NFL teams by nickname, as NFL pools name them
    expect(gameUpdate()).toMatchObject({
      home_team: 'Rams',
      home_score: 10,
      away_team: 'Chiefs',
      away_score: 17,
    })
  })

  it('writes ESPN\'s full team names on a March Madness pool', async () => {
    tables.sq_pools[0].event_type = 'march_madness'
    espnReplies({ ...ncaabFinal, header: { ...ncaabFinal.header, id: '401873096' } })
    await post({ sqGameId: GAME_ID })
    expect(gameUpdate()).toMatchObject({ home_team: 'Iowa Hawkeyes', away_team: 'Indiana Hoosiers' })
  })
})

describe('POST /api/squares/sync-score: a pool on a 5×5 grid', () => {
  it('saves the winner on the square of its own size', async () => {
    tables.sq_pools[0] = { ...tables.sq_pools[0], grid_size: 5, reverse_scoring: true }
    espnReplies(nflFinal)
    expect((await post({ sqGameId: GAME_ID })).status).toBe(200)
    const { home_score, away_score } = gameUpdate() as { home_score: number; away_score: number }
    // Numbers in order: digits 0 and 1 are on row 0, 2 and 3 on row 1, and so on
    const [home, away] = [Math.floor((home_score % 10) / 2), Math.floor((away_score % 10) / 2)]
    expect([home, away]).not.toEqual([home_score % 10, away_score % 10])
    expect(winnersWritten()).toEqual([['normal', `sq-${home}-${away}`], ['reverse', `sq-${away}-${home}`]])
  })
})
