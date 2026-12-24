import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POOLS, espnEvent, espnReply, memoryAdmin, ndEntry, ndGame, ndPick, ndWeek, tokenOf, type Row } from '@/lib/desperation/__tests__/memory-admin'

let world: ReturnType<typeof memoryAdmin>
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => world.admin }))
import { POST } from '../route'

const NOW = new Date('2026-10-23T18:00:00.000Z') // Friday; the week locks Sunday

/** Week 7, open: player 1 has picked two of its three games. */
function openWeek(over: Record<string, Row[]> = {}) {
  const synced = { last_synced_at: NOW.toISOString() }
  return memoryAdmin({
    ...POOLS,
    nd_weeks: [ndWeek(7)],
    nd_games: [ndGame('g1', 7, synced), ndGame('g2', 7, synced), ndGame('g3', 7, synced)],
    nd_entries: [ndEntry(1)],
    nd_picks: [ndPick('e001', 'g1', 'home'), ndPick('e001', 'g2', 'away')],
    nd_week_scores: [],
    ...over,
  })
}

async function pick(gameId: string, selection: 'home' | 'away' | null) {
  const res = await POST(new NextRequest('http://localhost/api/desperation/pick', {
    method: 'POST', body: JSON.stringify({ token: tokenOf(1), gameId, selection }),
  }))
  return { status: res.status, body: await res.json() }
}
const savedPicks = () => Object.fromEntries(world.tables.nd_picks.map((p) => [p.game_id, p.selection]))

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  world = openWeek()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('POST /api/desperation/pick', () => {
  it('saves a pick and returns the week as stored', async () => {
    const { status, body } = await pick('g3', 'home')
    expect(status).toBe(200)
    expect(body.picks).toEqual({ g1: 'home', g2: 'away', g3: 'home' })
    expect(savedPicks()).toEqual({ g1: 'home', g2: 'away', g3: 'home' })
  })

  it('removes a pick', async () => {
    const { status, body } = await pick('g1', null)
    expect(status).toBe(200)
    expect(body.picks).toEqual({ g2: 'away' })
    expect(savedPicks()).toEqual({ g2: 'away' })
  })

  it.each([
    ['removing', null, 'delete'],
    ['saving', 'away', 'upsert'],
  ] as const)('says so in plain words when %s a pick does not go through', async (_name, selection, op) => {
    world.fail({ table: 'nd_picks', op })
    const { status, body } = await pick('g1', selection)
    expect(status).toBe(500)
    expect(body).toEqual({ error: "That change didn't save. Please try again." })
    expect(savedPicks()).toEqual({ g1: 'home', g2: 'away' })
  })

  it('a pick that saved is never answered with an empty week when the week cannot be read back', async () => {
    world.fail({ table: 'nd_picks', op: 'select' })
    const { status, body } = await pick('g3', 'home')
    expect(status).toBe(200)
    expect(body.success).toBe(true)
    expect(body.picks).toBeNull()
    expect(savedPicks()).toEqual({ g1: 'home', g2: 'away', g3: 'home' })
  })
})

describe('a game whose kickoff moved after the schedule was loaded', () => {
  // Week 18 as loaded in November: ESPN's stand-in time, Saturday 11 pm Central, for every game.
  const STAND_IN = '2027-01-10T05:00:00.000Z'
  const SATURDAY_5PM = new Date('2027-01-09T23:00:00.000Z')
  const SATURDAY_3_30PM = '2027-01-09T21:30:00.000Z'
  const SUNDAY_NOON = '2027-01-10T18:00:00.000Z'

  function week18(last_synced_at: string) {
    vi.setSystemTime(SATURDAY_5PM)
    world = openWeek({
      nd_weeks: [ndWeek(18, { lock_at: SUNDAY_NOON, first_kickoff_at: STAND_IN, last_kickoff_at: STAND_IN })],
      nd_games: [
        ndGame('sat', 18, { kickoff_at: STAND_IN, last_synced_at }),
        ndGame('sun', 18, { kickoff_at: STAND_IN, last_synced_at }),
      ],
      nd_picks: [],
    })
    return world.tables.nd_games
  }
  const espnSays = (events: unknown[]) => {
    const fetchMock = vi.fn(async () => espnReply(events))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('cannot be picked even while another visit is the one asking ESPN', async () => {
    const [sat, sun] = week18('2026-11-12T23:38:47.000Z')
    world.tables.nd_weeks[0].sync_claimed_at = new Date(SATURDAY_5PM.getTime() - 5_000).toISOString()
    espnSays([espnEvent(sat, { date: SATURDAY_3_30PM, state: 'STATUS_IN_PROGRESS', home: 7, away: 3 }), espnEvent(sun, { date: SUNDAY_NOON })])
    expect((await pick('sat', 'home')).status).toBe(409)
    expect(savedPicks()).toEqual({})
  })

  it('cannot be picked once it has really started', async () => {
    const [sat, sun] = week18('2026-11-12T23:38:47.000Z')
    espnSays([espnEvent(sat, { date: SATURDAY_3_30PM, state: 'STATUS_IN_PROGRESS', home: 7, away: 3 }), espnEvent(sun, { date: SUNDAY_NOON })])
    const { status, body } = await pick('sat', 'home')
    expect(status).toBe(409)
    expect(body.locked).toBe(true)
    expect(savedPicks()).toEqual({})
  })

  it('leaves the rest of the week open', async () => {
    const [sat, sun] = week18('2026-11-12T23:38:47.000Z')
    espnSays([espnEvent(sat, { date: SATURDAY_3_30PM, state: 'STATUS_IN_PROGRESS', home: 7, away: 3 }), espnEvent(sun, { date: SUNDAY_NOON })])
    expect((await pick('sun', 'home')).status).toBe(200)
    expect(savedPicks()).toEqual({ sun: 'home' })
  })

  it('ESPN being down does not stop a pick: the stored time is used', async () => {
    week18('2026-11-12T23:38:47.000Z')
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('fetch failed'))))
    expect((await pick('sun', 'home')).status).toBe(200)
    expect(savedPicks()).toEqual({ sun: 'home' })
  })

  it('ESPN is not asked again when the times were checked within the hour', async () => {
    week18('2027-01-09T22:15:00.000Z')
    const fetchMock = espnSays([])
    expect((await pick('sun', 'home')).status).toBe(200)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
