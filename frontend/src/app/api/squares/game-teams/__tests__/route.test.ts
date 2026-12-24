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
const OTHER_POOL_ID = '66666666-6666-4666-8666-666666666666'
const OTHER_SQ_POOL_ID = '77777777-7777-4777-8777-777777777777'

// The NFL final fixture's ESPN id: Rams at home, Chiefs away
const ESPN_ID = '401873096'
// The college basketball final fixture's ESPN id: Iowa at home, Indiana away
const NCAAB_ID = '401921882'

type Row = Record<string, unknown>

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

// A small fake of the signed-in server client: rows per table, filtered by .eq(); updates and the
// winners RPC recorded
let user: { id: string } | null
let tables: Record<string, Row[]>
let writes: Array<{ table: string; values: Row; where: Array<[string, unknown]> }>
let rpcs: Array<{ name: string; args: Record<string, unknown> }>
let updateError: { message: string } | null

function fakeClient() {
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
        update: (values: Row) => ({
          eq: async (column: string, value: unknown) => {
            writes.push({ table, values, where: [[column, value]] })
            return { error: updateError }
          },
        }),
      }
      return builder
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, args })
      return { error: null }
    },
  }
}

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => fakeClient()) }))

import { GET, POST } from '../route'

const mockFetch = vi.fn()

beforeEach(() => {
  vi.stubGlobal('fetch', mockFetch)
  mockFetch.mockReset()
  user = { id: USER_ID }
  writes = []
  rpcs = []
  updateError = null
  tables = {
    // As create-pool-button creates an NFL playoffs row: no ESPN id, no kickoff time
    sq_games: [
      {
        id: GAME_ID,
        sq_pool_id: SQ_POOL_ID,
        espn_game_id: null,
        home_team: 'TBD',
        away_team: 'TBD',
        game_time: null,
        pays_halftime: false,
        halftime_home_score: null,
        halftime_away_score: null,
      },
    ],
    sq_pools: [
      {
        id: SQ_POOL_ID,
        pool_id: POOL_ID,
        event_type: 'nfl_playoffs',
        mode: 'full_playoff',
        numbers_locked: false,
        row_numbers: null,
        col_numbers: null,
        grid_size: 10,
        reverse_scoring: false,
      },
    ],
    pools: [
      { id: POOL_ID, org_id: ORG_ID, status: 'open' },
      { id: OTHER_POOL_ID, org_id: ORG_ID, status: 'open' },
    ],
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
    new NextRequest('http://localhost:3000/api/squares/game-teams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  )
const get = (params: Record<string, string>) =>
  GET(new NextRequest(`http://localhost:3000/api/squares/game-teams?${new URLSearchParams(params)}`))

function espnReplies(body: unknown) {
  mockFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => body })
}
function espnFails() {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mockFetch.mockResolvedValueOnce({ ok: false, status: 500, statusText: 'Internal Server Error', json: async () => ({}) })
}
/** The NFL final with ESPN's away side not named yet */
function awayTbdReply() {
  const body = nflFinalReply()
  const away = body.header.competitions[0].competitors.find((c) => (c as unknown as Row).homeAway === 'away')!
  away.team = { id: '-2', abbreviation: 'TBD', displayName: 'TBD' }
  return body
}

describe('POST /api/squares/game-teams: who may save', () => {
  it('needs a squares game id', async () => {
    expect((await post({ homeTeam: 'A', awayTeam: 'B' })).status).toBe(400)
    expect((await post('not json')).status).toBe(400)
    expect(writes).toEqual([])
  })

  it('answers 404 for a game that does not exist', async () => {
    expect((await post({ sqGameId: GAME_ID.replace('1111', '9999'), homeTeam: 'A', awayTeam: 'B' })).status).toBe(404)
  })

  it('answers 401 signed out and 403 to a member, without asking ESPN or writing', async () => {
    user = null
    expect((await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: ESPN_ID })).status).toBe(401)
    user = { id: USER_ID }
    tables.pool_memberships = [{ pool_id: POOL_ID, user_id: USER_ID, role: 'member', status: 'approved' }]
    expect((await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: ESPN_ID })).status).toBe(403)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  it('lets a super admin who is not a member of the pool or its org save', async () => {
    tables.pool_memberships = []
    tables.org_memberships = []
    tables.profiles = [{ id: USER_ID, is_super_admin: true }]
    const response = await post({ sqGameId: GAME_ID, homeTeam: 'Bills', awayTeam: 'Chiefs' })
    expect(response.status).toBe(200)
    expect(writes.map((w) => w.values)).toEqual([{ home_team: 'Bills', away_team: 'Chiefs' }])
  })

  it('answers 403 to a commissioner of another pool, without asking ESPN or writing', async () => {
    tables.sq_pools.push({ ...tables.sq_pools[0], id: OTHER_SQ_POOL_ID, pool_id: OTHER_POOL_ID })
    tables.pool_memberships = [{ pool_id: OTHER_POOL_ID, user_id: USER_ID, role: 'commissioner', status: 'approved' }]
    const response = await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: ESPN_ID })
    expect(response.status).toBe(403)
    expect((await get({ sqGameId: GAME_ID, espnGameId: ESPN_ID })).status).toBe(403)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  it("authorizes against the game's own pool, not one named in the request", async () => {
    tables.pool_memberships = [{ pool_id: OTHER_POOL_ID, user_id: USER_ID, role: 'commissioner', status: 'approved' }]
    const response = await post({ sqGameId: GAME_ID, sqPoolId: OTHER_POOL_ID, poolId: OTHER_POOL_ID, homeTeam: 'A', awayTeam: 'B' })
    expect(response.status).toBe(403)
    expect(writes).toEqual([])
  })
})

describe('POST /api/squares/game-teams: linking a game to ESPN', () => {
  it("writes ESPN's teams in ESPN's order when the typed pair is the other way round", async () => {
    espnReplies(nflFinal)
    const response = await post({
      sqGameId: GAME_ID,
      homeTeam: 'Chiefs',
      awayTeam: 'Rams',
      espnGameId: ESPN_ID,
    })
    expect(response.status).toBe(200)
    // An NFL pool names teams by nickname; one write, to this game
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({
      table: 'sq_games',
      values: { espn_game_id: ESPN_ID, home_team: 'Rams', away_team: 'Chiefs' },
      where: [['id', GAME_ID]],
    })
    expect(await response.json()).toEqual({
      success: true,
      espnGameId: ESPN_ID,
      homeTeam: 'Rams',
      awayTeam: 'Chiefs',
    })
  })

  it("writes ESPN's full team names on a March Madness pool", async () => {
    tables.sq_pools[0].event_type = 'march_madness'
    espnReplies(ncaabFinal)
    await post({ sqGameId: GAME_ID, homeTeam: 'Indiana', awayTeam: 'Iowa', espnGameId: NCAAB_ID })
    expect(writes[0].values).toMatchObject({ espn_game_id: NCAAB_ID, home_team: 'Iowa Hawkeyes', away_team: 'Indiana Hoosiers' })
  })

  it('saves the same names the check showed', async () => {
    espnReplies(nflFinal)
    const shown = await (await get({ sqGameId: GAME_ID, espnGameId: ESPN_ID })).json()
    espnReplies(nflFinal)
    await post({ sqGameId: GAME_ID, homeTeam: 'x', awayTeam: 'y', espnGameId: ESPN_ID })
    expect(writes[0].values).toMatchObject({ home_team: shown.homeTeam, away_team: shown.awayTeam })
  })

  it("looks the id up in the pool's league: men's college basketball for March Madness", async () => {
    tables.sq_pools[0].event_type = 'march_madness'
    espnReplies(nflFinal)
    await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: ESPN_ID, sport: 'nfl' })
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe(`https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event=${ESPN_ID}`)
    expect(init).toMatchObject({ cache: 'no-store' })
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('keeps the typed names while ESPN has not named both teams', async () => {
    espnReplies(awayTbdReply())
    await post({ sqGameId: GAME_ID, homeTeam: ' Rams ', awayTeam: 'Chiefs', espnGameId: ESPN_ID })
    expect(writes[0].values).toMatchObject({ espn_game_id: ESPN_ID, home_team: 'Rams', away_team: 'Chiefs' })
  })

  it('re-takes ESPN\'s names when a linked game is saved again with its id unchanged', async () => {
    tables.sq_games[0] = { ...tables.sq_games[0], espn_game_id: ESPN_ID }
    espnReplies(nflFinal)
    await post({ sqGameId: GAME_ID, homeTeam: 'Chiefs', awayTeam: 'Rams', espnGameId: ESPN_ID })
    expect(writes[0].values).toMatchObject({ home_team: 'Rams', away_team: 'Chiefs' })
    expect(writes[0].values).not.toHaveProperty('espn_game_id')
  })

  it('refuses an id ESPN does not know, and writes nothing', async () => {
    espnReplies({})
    const response = await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: '999' })
    expect(response.status).toBe(422)
    expect((await response.json()).error).toBe('ESPN has no game with that id.')
    expect(writes).toEqual([])
  })

  it('answers 502 when ESPN fails or does not answer, and writes nothing', async () => {
    espnFails()
    const failed = await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: ESPN_ID })
    expect(failed.status).toBe(502)
    expect((await failed.json()).error).toBe('Could not reach ESPN. Try again.')

    mockFetch.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
    expect((await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: ESPN_ID })).status).toBe(502)
    expect(writes).toEqual([])
  })

  it('refuses an id sent as anything but a string, without asking ESPN or clearing the link', async () => {
    tables.sq_games[0] = { ...tables.sq_games[0], espn_game_id: ESPN_ID }
    for (const espnGameId of [Number(ESPN_ID), null, { id: ESPN_ID }, [ESPN_ID], true]) {
      const response = await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId })
      expect(response.status).toBe(400)
    }
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  it('refuses an id that is not a number, without asking ESPN', async () => {
    const response = await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: '401/../x' })
    expect(response.status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  it('clears the id and saves the typed names, without asking ESPN', async () => {
    tables.sq_games[0] = { ...tables.sq_games[0], espn_game_id: ESPN_ID }
    const response = await post({ sqGameId: GAME_ID, homeTeam: 'Bills', awayTeam: 'Chiefs', espnGameId: ' ' })
    expect(response.status).toBe(200)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes[0].values).toEqual({ espn_game_id: null, home_team: 'Bills', away_team: 'Chiefs' })
  })

  it('needs both names when they do not come from ESPN', async () => {
    expect((await post({ sqGameId: GAME_ID, homeTeam: 'Bills', awayTeam: '  ' })).status).toBe(400)
    expect(writes).toEqual([])
  })

  it('reports a failed save', async () => {
    updateError = { message: 'permission denied' }
    const response = await post({ sqGameId: GAME_ID, homeTeam: 'Bills', awayTeam: 'Chiefs' })
    expect(response.status).toBe(500)
  })
})

// ESPN's reply decides what a link writes: a game not started takes ESPN's names and
// kickoff time; a game already under way or over takes everything Sync now writes
describe('POST /api/squares/game-teams: what linking writes', () => {
  it('a game not started: the id, ESPN\'s names and ESPN\'s kickoff time, nothing else', async () => {
    espnReplies(liveNflReply({ status: 'STATUS_SCHEDULED', quarters: 0 }))
    expect((await post({ sqGameId: GAME_ID, homeTeam: 'Chiefs', awayTeam: 'Rams', espnGameId: ESPN_ID })).status).toBe(200)
    expect(writes).toEqual([
      {
        table: 'sq_games',
        values: { espn_game_id: ESPN_ID, home_team: 'Rams', away_team: 'Chiefs', game_time: '2026-12-04T01:15:00.000Z' },
        where: [['id', GAME_ID]],
      },
    ])
    expect(rpcs).toEqual([])
  })

  it('a game under way: the score, status and clock in the same write as the id and names', async () => {
    espnReplies(liveNflReply({ status: 'STATUS_IN_PROGRESS', period: 3, clock: '7:45', quarters: 3 }))
    await post({ sqGameId: GAME_ID, homeTeam: 'Chiefs', awayTeam: 'Rams', espnGameId: ESPN_ID })
    expect(writes).toHaveLength(1)
    expect(writes[0].values).toEqual({
      espn_game_id: ESPN_ID,
      game_time: '2026-12-04T01:15:00.000Z',
      home_team: 'Rams',
      away_team: 'Chiefs',
      status: 'in_progress',
      home_score: 10,
      away_score: 9,
      current_period: 3,
      current_clock: '7:45',
      q1_home_score: 0,
      q1_away_score: 0,
    })
  })

  it('a hand-scored final typed the other way round ends with names, scores and winners all in ESPN\'s order', async () => {
    // Typed Chiefs at home with the final entered by hand (Chiefs 17, Rams 10), its winner recorded
    tables.sq_games[0] = {
      ...tables.sq_games[0],
      home_team: 'Chiefs',
      away_team: 'Rams',
      status: 'final',
      home_score: 17,
      away_score: 10,
    }
    tables.sq_pools[0] = { ...tables.sq_pools[0], numbers_locked: true, row_numbers: DIGITS, col_numbers: DIGITS }
    tables.sq_squares = DIGITS.flatMap((r) =>
      DIGITS.map((c) => ({ id: `sq-${r}-${c}`, sq_pool_id: SQ_POOL_ID, row_index: r, col_index: c, participant_name: `P${r}${c}` }))
    )
    tables.sq_winners = [{ sq_game_id: GAME_ID, square_id: 'sq-7-0', win_type: 'normal' }]

    // ESPN has the Rams at home: Rams 10, Chiefs 17
    espnReplies(nflFinal)
    const response = await post({ sqGameId: GAME_ID, homeTeam: 'Chiefs', awayTeam: 'Rams', espnGameId: ESPN_ID })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ homeTeam: 'Rams', awayTeam: 'Chiefs' })

    expect(writes).toHaveLength(1)
    expect(writes[0].values).toMatchObject({
      espn_game_id: ESPN_ID,
      home_team: 'Rams',
      home_score: 10,
      away_team: 'Chiefs',
      away_score: 17,
      status: 'final',
    })
    // Home 10 is the row digit 0, away 17 the column digit 7: the Rams' row, the Chiefs' column
    expect(rpcs).toHaveLength(1)
    expect(rpcs[0].name).toBe('replace_sq_game_winners')
    expect(rpcs[0].args).toMatchObject({
      p_sq_game_id: GAME_ID,
      p_winners: [{ square_id: 'sq-0-7', win_type: 'normal', winner_name: 'P07' }],
    })
  })

  it('records no winner on a linked final while numbers are not locked', async () => {
    espnReplies(nflFinal)
    await post({ sqGameId: GAME_ID, homeTeam: 'Chiefs', awayTeam: 'Rams', espnGameId: ESPN_ID })
    expect(writes[0].values).toMatchObject({ status: 'final', home_score: 10, away_score: 17 })
    expect(rpcs).toEqual([])
  })
})

describe('POST /api/squares/game-teams: pools whose ESPN id is not set by hand', () => {
  it('refuses to change the id of a College Football game, without asking ESPN', async () => {
    tables.sq_pools[0].event_type = 'custom'
    tables.sq_games[0] = { ...tables.sq_games[0], espn_game_id: '100' }
    const response = await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: ESPN_ID })
    expect(response.status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes).toEqual([])
    // Clearing it is a change too
    expect((await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: '' })).status).toBe(400)
  })

  it('refuses to link a single-game pool', async () => {
    tables.sq_pools[0] = { ...tables.sq_pools[0], event_type: 'single_game', mode: 'single_game' }
    expect((await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: ESPN_ID })).status).toBe(400)
    // A single-game pool is told by its mode, whatever its event type says
    tables.sq_pools[0].event_type = 'nfl_playoffs'
    expect((await post({ sqGameId: GAME_ID, homeTeam: 'A', awayTeam: 'B', espnGameId: ESPN_ID })).status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  it('still saves typed names on a College Football or single-game game, leaving the id alone', async () => {
    tables.sq_pools[0].event_type = 'custom'
    tables.sq_games[0] = { ...tables.sq_games[0], espn_game_id: '100' }
    expect((await post({ sqGameId: GAME_ID, homeTeam: 'Minnesota', awayTeam: 'New Mexico' })).status).toBe(200)
    // The id as it already is counts as no change
    expect((await post({ sqGameId: GAME_ID, homeTeam: 'Minnesota', awayTeam: 'New Mexico', espnGameId: '100' })).status).toBe(200)

    tables.sq_pools[0] = { ...tables.sq_pools[0], event_type: 'single_game', mode: 'single_game' }
    expect((await post({ sqGameId: GAME_ID, homeTeam: 'Chiefs', awayTeam: 'Eagles' })).status).toBe(200)

    expect(mockFetch).not.toHaveBeenCalled()
    expect(writes.map((w) => w.values)).toEqual([
      { home_team: 'Minnesota', away_team: 'New Mexico' },
      { home_team: 'Minnesota', away_team: 'New Mexico' },
      { home_team: 'Chiefs', away_team: 'Eagles' },
    ])
  })
})

describe('GET /api/squares/game-teams: what ESPN lists for an id', () => {
  it("answers ESPN's teams in ESPN's order, writing nothing", async () => {
    espnReplies(nflFinal)
    const response = await get({ sqGameId: GAME_ID, espnGameId: ESPN_ID })
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({
      espnGameId: ESPN_ID,
      homeTeam: 'Rams',
      awayTeam: 'Chiefs',
      bothNamed: true,
    })
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(writes).toEqual([])
  })

  it('says when ESPN has not named both teams', async () => {
    espnReplies(awayTbdReply())
    expect(await (await get({ sqGameId: GAME_ID, espnGameId: ESPN_ID })).json()).toMatchObject({
      awayTeam: 'TBD',
      bothNamed: false,
    })
  })

  it('answers 422 for an id ESPN does not know and 502 when ESPN fails', async () => {
    espnReplies({})
    const unknown = await get({ sqGameId: GAME_ID, espnGameId: '999' })
    expect(unknown.status).toBe(422)
    expect((await unknown.json()).error).toBe('ESPN has no game with that id.')
    espnFails()
    const failed = await get({ sqGameId: GAME_ID, espnGameId: ESPN_ID })
    expect(failed.status).toBe(502)
    expect((await failed.json()).error).toBe('Could not reach ESPN. Try again.')
  })

  it('needs a commissioner of the game\'s pool', async () => {
    user = null
    expect((await get({ sqGameId: GAME_ID, espnGameId: ESPN_ID })).status).toBe(401)
    user = { id: USER_ID }
    tables.pool_memberships = []
    expect((await get({ sqGameId: GAME_ID, espnGameId: ESPN_ID })).status).toBe(403)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('refuses a College Football or single-game pool, and a bad id, without asking ESPN', async () => {
    expect((await get({ sqGameId: GAME_ID, espnGameId: 'abc' })).status).toBe(400)
    expect((await get({ sqGameId: 'nope', espnGameId: ESPN_ID })).status).toBe(400)
    tables.sq_pools[0].event_type = 'custom'
    expect((await get({ sqGameId: GAME_ID, espnGameId: ESPN_ID })).status).toBe(400)
    tables.sq_pools[0] = { ...tables.sq_pools[0], event_type: 'single_game', mode: 'single_game' }
    expect((await get({ sqGameId: GAME_ID, espnGameId: ESPN_ID })).status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})
