import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { getDesperationData } from '@/lib/data/desperation'
import { buildBoard, getFreshWeeks, recomputeWeekScores, shouldLazySync, syncScoresWeek, type EntryContext } from '../server'
import type { NdGame, NdWeek } from '../types'
import { POOLS, SEASON, espnEvent, espnReply, memoryAdmin, ndEntry, ndGame, ndPick, ndScore, ndWeek, pad, type Row } from './memory-admin'

const NOW = new Date('2026-10-27T05:00:00.000Z') // just after the Monday game

/** The commissioner page reads players and scores with the admin client it makes itself. */
let pageWorld: ReturnType<typeof memoryAdmin>
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => pageWorld.admin }))
function commissionerPage(world: ReturnType<typeof memoryAdmin>) {
  pageWorld = world
  return getDesperationData(world.admin, 'p1', { email: null, isCommissioner: true, isSuperAdmin: false })
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const pointsOf = (rows: Row[]) => Object.fromEntries(rows.map((r) => [r.entry_id, r.points]))

/** Week 7, over: the home team won both games. Player 1 took both, player 2 missed one, player 3 sat out. */
function finishedWeek(over: Record<string, Row[]> = {}) {
  const g1 = ndGame('g1', 7, { status: 'final', winner: 'home' })
  const g2 = ndGame('g2', 7, { status: 'final', winner: 'home' })
  return memoryAdmin({
    ...POOLS,
    nd_weeks: [ndWeek(7, { status: 'in_progress' })],
    nd_games: [g1, g2],
    nd_entries: [ndEntry(1), ndEntry(2), ndEntry(3)],
    nd_picks: [ndPick('e001', 'g1', 'home'), ndPick('e001', 'g2', 'home'), ndPick('e002', 'g1', 'home'), ndPick('e002', 'g2', 'away')],
    nd_week_scores: [],
    ...over,
  })
}

describe('recomputeWeekScores', () => {
  it('scores a finished week, with zero for a player who made no picks', async () => {
    const { admin, tables } = finishedWeek()
    await recomputeWeekScores(admin, SEASON, 7)
    expect(pointsOf(tables.nd_week_scores)).toEqual({ e001: 3, e002: 0, e003: 0 })
    expect(tables.nd_week_scores.every((r) => r.finalized)).toBe(true)
  })

  it.each(['nd_games', 'nd_pools', 'nd_entries', 'nd_picks'])('changes no score when %s cannot be read', async (table) => {
    const saved = [ndScore('e001', 7, 3), ndScore('e002', 7, 0), ndScore('e003', 7, 0)]
    const { admin, tables, fail } = finishedWeek({ nd_week_scores: saved })
    fail({ table, op: 'select' })
    await expect(recomputeWeekScores(admin, SEASON, 7)).rejects.toThrow(`${table} select failed`)
    expect(tables.nd_week_scores).toEqual(saved)
  })

  it('counts every pick when a week has more than 1,000 of them', async () => {
    const games = Array.from({ length: 16 }, (_, i) => ndGame(`g${pad(i)}`, 7, { status: 'final', winner: 'home' }))
    const entries = Array.from({ length: 70 }, (_, i) => ndEntry(i + 1))
    const picks = entries.flatMap((e) => games.map((g) => ndPick(String(e.id), String(g.id), 'home')))
    const { admin, tables } = finishedWeek({ nd_games: games, nd_entries: entries, nd_picks: picks })
    await recomputeWeekScores(admin, SEASON, 7)
    expect(tables.nd_week_scores).toHaveLength(70)
    expect(new Set(tables.nd_week_scores.map((r) => r.points))).toEqual(new Set([136]))
  })
})

describe('finishing a week', () => {
  /** The last game ends: ESPN says final, the database still has it in progress. */
  function lastGameEnds() {
    const world = finishedWeek()
    const g2 = world.tables.nd_games.find((g) => g.id === 'g2')!
    Object.assign(g2, { status: 'in_progress', winner: null, qualifies: false })
    const events = [
      espnEvent(world.tables.nd_games[0], { state: 'STATUS_FINAL', home: 20, away: 10 }),
      espnEvent(g2, { state: 'STATUS_FINAL', home: 20, away: 10 }),
    ]
    vi.stubGlobal('fetch', vi.fn(async () => espnReply(events)))
    return world
  }
  const storedGames = (tables: Record<string, Row[]>) => tables.nd_games as unknown as NdGame[]

  it('a week whose scores could not be worked out is not marked final', async () => {
    const { admin, tables, fail } = lastGameEnds()
    fail({ table: 'nd_picks', op: 'select' })
    await expect(syncScoresWeek(admin, SEASON, 7)).rejects.toThrow('nd_picks select failed')
    expect(tables.nd_weeks[0].status).toBe('in_progress')
    expect(tables.nd_week_scores).toEqual([])
  })

  it('the next visit finishes a week that was left unfinished, with the right points', async () => {
    const { admin, tables, fail, heal } = lastGameEnds()
    fail({ table: 'nd_picks', op: 'select' })
    await syncScoresWeek(admin, SEASON, 7).catch(() => {})
    heal()

    vi.setSystemTime(new Date(NOW.getTime() + 60_000))
    expect(shouldLazySync(storedGames(tables), 'in_progress')).toBe(true)
    await syncScoresWeek(admin, SEASON, 7)
    expect(tables.nd_weeks[0].status).toBe('final')
    expect(pointsOf(tables.nd_week_scores)).toEqual({ e001: 3, e002: 0, e003: 0 })
  })

  it('a finished week is never refreshed again by a visit', () => {
    const { tables } = finishedWeek()
    expect(shouldLazySync(storedGames(tables), 'final')).toBe(false)
  })
})

describe('keeping kickoff times fresh', () => {
  const upcoming = (last_synced_at: string) => [ndGame('g1', 8, { kickoff_at: '2026-11-01T18:00:00.000Z', last_synced_at })] as unknown as NdGame[]

  it('a visit checks ESPN when an upcoming week was last checked over an hour ago', () => {
    expect(shouldLazySync(upcoming('2026-10-27T03:59:00.000Z'), 'open')).toBe(true)
  })

  it('a visit does not ask again within the hour', () => {
    expect(shouldLazySync(upcoming('2026-10-27T04:01:00.000Z'), 'open')).toBe(false)
  })

  it("the week's first and last kickoff follow its games, and its lock does not move", async () => {
    const game = ndGame('g1', 8, { kickoff_at: '2026-11-02T05:00:00.000Z' })
    const later = ndGame('g2', 8, { kickoff_at: '2026-11-02T05:00:00.000Z' })
    const { admin, tables } = memoryAdmin({
      ...POOLS, nd_weeks: [ndWeek(8, { lock_at: '2026-11-01T18:00:00.000Z', first_kickoff_at: '2026-11-02T05:00:00.000Z', last_kickoff_at: '2026-11-02T05:00:00.000Z' })],
      nd_games: [game, later], nd_entries: [ndEntry(1)], nd_picks: [], nd_week_scores: [],
    })
    vi.stubGlobal('fetch', vi.fn(async () => espnReply([
      espnEvent(game, { date: '2026-10-31T20:30:00.000Z' }), espnEvent(later, { date: '2026-11-01T18:00:00.000Z' }),
    ])))
    await syncScoresWeek(admin, SEASON, 8)
    expect(tables.nd_weeks[0]).toMatchObject({
      status: 'open', first_kickoff_at: '2026-10-31T20:30:00.000Z', last_kickoff_at: '2026-11-01T18:00:00.000Z', lock_at: '2026-11-01T18:00:00.000Z',
    })
  })
})

describe('a week nobody was watching when it ended', () => {
  // Week 17's last game ended overnight with no visit, so its final score was never stored; Week 18 is current now
  const last = ndGame('g17', 17, { status: 'in_progress', kickoff_at: '2026-10-27T00:15:00.000Z' })
  const world = (over: Record<string, Row[]> = {}) => memoryAdmin({
    ...POOLS,
    nd_weeks: [
      ndWeek(17, { status: 'in_progress' }),
      ndWeek(18, { lock_at: '2026-11-01T18:00:00.000Z', first_kickoff_at: '2026-11-01T18:00:00.000Z', last_kickoff_at: '2026-11-01T18:00:00.000Z' }),
    ],
    nd_games: [last], nd_entries: [ndEntry(1), ndEntry(2)], nd_picks: [ndPick('e001', 'g17', 'home')], nd_week_scores: [], ...over,
  })
  const final = () => vi.fn(async () => espnReply([espnEvent(last, { state: 'STATUS_FINAL', home: 24, away: 10 })]))
  beforeEach(() => vi.setSystemTime(new Date('2026-10-28T15:00:00.000Z')))

  it('is finished by the next visit, so its points count and the playoff is set', async () => {
    vi.stubGlobal('fetch', final())
    const { admin, tables } = world()
    const weeks = await getFreshWeeks(admin, SEASON)
    expect(weeks.map((w) => w.status)).toEqual(['final', 'open'])
    expect(pointsOf(tables.nd_week_scores)).toEqual({ e001: 1, e002: 0 })
  })

  it('asks ESPN nothing once every earlier week is finished', async () => {
    const fetch = final()
    vi.stubGlobal('fetch', fetch)
    await getFreshWeeks(world({ nd_weeks: [ndWeek(17, { status: 'final' }), ndWeek(18, { last_kickoff_at: '2026-11-01T18:00:00.000Z' })] }).admin, SEASON)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('still returns the weeks when ESPN cannot be reached', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down') }))
    expect((await getFreshWeeks(world().admin, SEASON)).map((w) => w.status)).toEqual(['in_progress', 'open'])
  })
})

describe('season totals', () => {
  /** A full season: 57 players, 18 finished weeks, so 1,026 score rows. Player n earns n points every week. */
  function fullSeason() {
    const entries = Array.from({ length: 57 }, (_, i) => ndEntry(i + 1))
    const weeks = Array.from({ length: 18 }, (_, i) => ndWeek(i + 1, { status: 'final' }))
    return memoryAdmin({
      ...POOLS,
      nd_weeks: weeks,
      nd_games: [ndGame('g18', 18, { status: 'final', winner: 'home' })],
      nd_entries: entries,
      nd_picks: [ndPick('e001', 'g18', 'home')],
      nd_week_scores: entries.flatMap((e, i) => weeks.map((w) => ndScore(String(e.id), Number(w.week_number), i + 1))),
    })
  }
  // Weeks 1 to 17: the playoff week is its own competition
  const everyTotal = Object.fromEntries(Array.from({ length: 57 }, (_, i) => [`e${pad(i + 1)}`, (i + 1) * 17]))

  function board({ admin, tables }: ReturnType<typeof memoryAdmin>) {
    const ctx = { entry: tables.nd_entries[0], ndPool: tables.nd_pools[0], pool: tables.pools[0] } as unknown as EntryContext
    const weeks = tables.nd_weeks as unknown as NdWeek[]
    return buildBoard(admin, ctx, weeks[17], tables.nd_games as unknown as NdGame[], weeks)
  }

  it('the board adds up every week for every player when the season has more than 1,000 scores', async () => {
    const { entries } = await board(fullSeason())
    expect(Object.fromEntries(entries.map((e) => [e.id, e.seasonPoints]))).toEqual(everyTotal)
  })

  it('the commissioner page shows the same totals', async () => {
    const { ndSeasonTotals } = await commissionerPage(fullSeason())
    expect(ndSeasonTotals).toEqual(everyTotal)
  })

  it('the board and the commissioner page agree on the champion, the playoff and its winner', async () => {
    const { finish, seasonWeek, playoffWeek } = await board(fullSeason())
    expect([seasonWeek, playoffWeek]).toEqual([17, 18])
    expect(finish?.championIds).toEqual(['e057'])
    expect(finish?.playoffIds).toEqual(['e057', 'e056', 'e055', 'e054', 'e053', 'e052', 'e051', 'e050', 'e049', 'e048'])
    expect(finish?.result?.winnerIds).toEqual(['e057'])
    expect((await commissionerPage(fullSeason())).ndFinish).toEqual(finish)
  })

  it('with Week 18 being played, nothing about its points is in the finish', async () => {
    const world = fullSeason()
    Object.assign(world.tables.nd_weeks[17], { status: 'in_progress' })
    for (const s of world.tables.nd_week_scores) if (s.week_number === 18) s.finalized = false
    expect((await board(world)).finish?.result).toBeNull()
    expect((await commissionerPage(world)).ndFinish?.result).toBeNull()
  })

  it('a disabled player is in neither list on both pages', async () => {
    const world = fullSeason()
    world.tables.nd_entries[56].active = false
    const { finish } = await board(world)
    expect(finish?.championIds).toEqual(['e056'])
    expect(finish?.playoffIds).toContain('e047')
    expect((await commissionerPage(world)).ndFinish).toEqual(finish)
  })

  it('before Week 17 is over there is no champion and no playoff', async () => {
    const world = fullSeason()
    Object.assign(world.tables.nd_weeks[16], { status: 'in_progress' })
    expect((await board(world)).finish).toBeNull()
    expect((await commissionerPage(world)).ndFinish).toBeNull()
  })

  it.each(['nd_entries', 'nd_picks', 'nd_week_scores'])('the board is not built from missing %s', async (table) => {
    const world = fullSeason()
    world.fail({ table, op: 'select' })
    await expect(board(world)).rejects.toThrow(`${table} select failed`)
  })

  it('a second page that fails to load stops the board too', async () => {
    const world = fullSeason()
    world.fail({ table: 'nd_week_scores', op: 'select', after: 1 })
    await expect(board(world)).rejects.toThrow('nd_week_scores select failed')
  })

  it.each(['nd_entries', 'nd_week_scores'])('the commissioner page does not show zeros when %s cannot be read', async (table) => {
    const world = fullSeason()
    world.fail({ table, op: 'select' })
    await expect(commissionerPage(world)).rejects.toThrow(`${table} select failed`)
  })
})
