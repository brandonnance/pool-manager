import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { getDesperationData } from '@/lib/data/desperation'
import { buildBoard, getFreshWeekGames, getFreshWeeks, recomputeWeekScores, shouldLazySync, syncScheduleWeek, syncScoresWeek, type EntryContext } from '../server'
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

describe('a broken reply from ESPN', () => {
  /** Week 7: g1 is over and stored, g2 is being played. ESPN answers with whatever `events` says. */
  function playing(events: (g1: Row, g2: Row) => unknown[]) {
    const world = finishedWeek()
    const [g1, g2] = world.tables.nd_games
    Object.assign(g2, { status: 'in_progress', winner: null, qualifies: false, home_score: 17, away_score: 10 })
    vi.stubGlobal('fetch', vi.fn(async () => espnReply(events(g1, g2))))
    return { ...world, g1, g2 }
  }
  const noScore = { state: 'STATUS_FINAL', home: null, away: null }
  const over = { state: 'STATUS_FINAL', home: 20, away: 10 }

  it('a game called final with no score does not close the week or score anyone zero for good', async () => {
    const { admin, tables } = playing((g1, g2) => [espnEvent(g1, over), espnEvent(g2, noScore)])
    await syncScoresWeek(admin, SEASON, 7)
    expect(tables.nd_weeks[0].status).toBe('in_progress')
    expect(tables.nd_week_scores.some((r) => r.finalized)).toBe(false)
    expect(shouldLazySync(tables.nd_games as unknown as NdGame[], 'in_progress', new Date(NOW.getTime() + 60_000))).toBe(true)
  })

  it.each([
    ['final with no score', noScore],
    ['not started', {}],
  ])('a stored result stays when ESPN now says %s', async (_what, reply) => {
    const { admin, g1 } = playing((a, b) => [espnEvent(a, reply), espnEvent(b, over)])
    await syncScoresWeek(admin, SEASON, 7)
    expect(g1).toMatchObject({ status: 'final', winner: 'home', qualifies: true, home_score: 20, away_score: 10 })
    await syncScheduleWeek(admin, SEASON, 7)
    expect(g1).toMatchObject({ status: 'final', winner: 'home', qualifies: true, home_score: 20, away_score: 10 })
  })

  it('a corrected score, and a cancellation, still replace a stored result', async () => {
    const { admin, g1, g2 } = playing((a, b) => [espnEvent(a, { state: 'STATUS_FINAL', home: 10, away: 13 }), espnEvent(b, { state: 'STATUS_CANCELED' })])
    Object.assign(g2, { status: 'final', winner: 'home', qualifies: true })
    await syncScoresWeek(admin, SEASON, 7)
    expect(g1).toMatchObject({ status: 'final', winner: 'away', home_score: 10, away_score: 13 })
    expect(g2).toMatchObject({ status: 'canceled', winner: null })
  })

  it('a postponement replaces a stored result too', async () => {
    const { admin, g1 } = playing((a, b) => [espnEvent(a, { state: 'STATUS_POSTPONED' }), espnEvent(b, over)])
    await syncScoresWeek(admin, SEASON, 7)
    expect(g1).toMatchObject({ status: 'postponed', winner: null })
  })

  it('the running score stays on screen when a reply leaves it out', async () => {
    const { admin, g2 } = playing((a, b) => [espnEvent(a, over), espnEvent(b, noScore)])
    await syncScoresWeek(admin, SEASON, 7)
    expect(g2).toMatchObject({ status: 'in_progress', home_score: 17, away_score: 10, winner: null })
  })

  it('a score that could not be saved is a failed check, not a good one', async () => {
    const { admin, tables, fail } = playing((a, b) => [espnEvent(a, over), espnEvent(b, over)])
    fail({ table: 'nd_games', op: 'update', after: 1, times: 1 })
    await expect(syncScoresWeek(admin, SEASON, 7)).rejects.toThrow('nd_games update failed')
    expect(tables.nd_weeks[0]).toMatchObject({ status: 'in_progress', sync_failed_at: NOW.toISOString() })
  })

  it('loading the schedule after the last game scores the week before calling it final', async () => {
    const { admin, tables } = playing((a, b) => [espnEvent(a, over), espnEvent(b, over)])
    await syncScheduleWeek(admin, SEASON, 7)
    expect(tables.nd_weeks[0].status).toBe('final')
    expect(pointsOf(tables.nd_week_scores)).toEqual({ e001: 3, e002: 0, e003: 0 })
    expect(tables.nd_week_scores.every((r) => r.finalized)).toBe(true)
  })

  it('loading the schedule leaves the week unfinished when it cannot be scored', async () => {
    const { admin, tables, fail } = playing((a, b) => [espnEvent(a, over), espnEvent(b, over)])
    fail({ table: 'nd_picks', op: 'select' })
    await expect(syncScheduleWeek(admin, SEASON, 7)).rejects.toThrow()
    expect(tables.nd_weeks[0].status).toBe('in_progress')
  })

  it.each([['no games', () => []], ['only games this week does not have', () => [espnEvent(ndGame('other', 7))]]])(
    'a reply with %s is a failed check: nothing is saved', async (_what, events) => {
      const { admin, tables, g2 } = playing(events)
      await expect(syncScoresWeek(admin, SEASON, 7)).rejects.toThrow("none of the week's games")
      expect(g2).toMatchObject({ status: 'in_progress', home_score: 17 })
      expect(tables.nd_week_scores).toEqual([])
    })
})

describe('one visitor at a time asks ESPN', () => {
  function playing() {
    const world = finishedWeek()
    const [g1, g2] = world.tables.nd_games
    Object.assign(g2, { status: 'in_progress', winner: null, qualifies: false })
    const fetch = vi.fn(async () => espnReply([espnEvent(g1, { state: 'STATUS_FINAL', home: 20, away: 10 }), espnEvent(g2, { state: 'STATUS_IN_PROGRESS', home: 7, away: 3 })]))
    vi.stubGlobal('fetch', fetch)
    return { ...world, fetch, week: world.tables.nd_weeks[0] as unknown as NdWeek }
  }
  const later = (seconds: number) => vi.setSystemTime(new Date(NOW.getTime() + seconds * 1000))

  it('a burst of visits makes one call, and the others get the stored games at once', async () => {
    const { admin, week, fetch } = playing()
    const seen = await Promise.all(Array.from({ length: 5 }, () => getFreshWeekGames(admin, week)))
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(seen.every((games) => games.length === 2)).toBe(true)
    later(50)
    await getFreshWeekGames(admin, week)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('while ESPN is down, one visit in 45 seconds waits for it, and the failure is kept until a check works', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { admin, week, fetch, tables } = playing()
    const answer = fetch.getMockImplementation()!
    fetch.mockImplementation(async () => { throw new Error('down') })
    await getFreshWeekGames(admin, week)
    later(30)
    expect(await getFreshWeekGames(admin, week)).toHaveLength(2)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(tables.nd_weeks[0].sync_failed_at).toBe(NOW.toISOString())
    fetch.mockImplementation(answer)
    later(50)
    await getFreshWeekGames(admin, week)
    expect(tables.nd_weeks[0].sync_failed_at).toBeNull()
  })

  it('a claim that cannot be written does not stop the scores', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { admin, week, fetch, fail } = playing()
    fail({ table: 'nd_weeks', op: 'update', times: 1 })
    await getFreshWeekGames(admin, week)
    expect(fetch).toHaveBeenCalledTimes(1)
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
