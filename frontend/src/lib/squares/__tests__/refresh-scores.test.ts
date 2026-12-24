import { describe, it, expect, vi } from 'vitest'
import {
  refreshBowlSeasonScores,
  supabaseScoreStore,
  type PoolForRefresh,
  type RecordedWinner,
  type ScoreStore,
} from '../refresh-scores'
import type { BowlGameRow, GamePatch } from '../bowl-season'
import type { PostseasonGame } from '../espn-postseason'
import type { EspnGameSnapshot } from '../espn-game'
import type { WinnerSquare } from '../game-winners'
import type { WinnerInsert } from '../winners'
import nflFinal from './fixtures/espn-summary-nfl-final.json'

const NOW = new Date('2026-12-19T18:00:00Z')
const ROWS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

function grid(): WinnerSquare[] {
  const out: WinnerSquare[] = []
  for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) out.push({ id: `sq-${r}-${c}`, row_index: r, col_index: c, participant_name: `P${r}${c}` })
  return out
}

function gameRow(over: Partial<BowlGameRow> = {}): BowlGameRow {
  return {
    id: 'g1',
    espn_game_id: '100',
    game_name: 'Rate Bowl',
    home_team: 'Minnesota',
    away_team: 'New Mexico',
    round: 'cfb_bowl',
    game_time: '2026-12-19T17:00:00.000Z',
    display_order: 1,
    status: 'scheduled',
    home_score: null,
    away_score: null,
    q1_home_score: null,
    q1_away_score: null,
    halftime_home_score: null,
    halftime_away_score: null,
    q3_home_score: null,
    q3_away_score: null,
    current_period: null,
    current_clock: null,
    pays_halftime: false,
    included: true,
    ...over,
  }
}

function espnGame(over: Partial<PostseasonGame> = {}): PostseasonGame {
  return {
    espn_game_id: '100',
    game_name: 'Rate Bowl',
    round: 'cfb_bowl',
    game_time: '2026-12-19T17:00:00.000Z',
    home_team: 'Minnesota',
    away_team: 'New Mexico',
    home_score: null,
    away_score: null,
    q1_home_score: null,
    q1_away_score: null,
    halftime_home_score: null,
    halftime_away_score: null,
    q3_home_score: null,
    q3_away_score: null,
    status: 'scheduled',
    canceled: false,
    period: 0,
    clock: '0:00',
    ...over,
  }
}

interface World {
  pool: PoolForRefresh | null
  games: BowlGameRow[]
  squares: WinnerSquare[]
  winners: RecordedWinner[]
  lastClaim: Date | null
}

function world(over: Partial<World> = {}): World {
  return {
    pool: {
      id: 'sq1',
      event_type: 'custom',
      pool_status: 'locked',
      numbers_locked: true,
      row_numbers: ROWS,
      col_numbers: ROWS,
      grid_size: 10,
      reverse_scoring: true,
      scores_synced_at: null,
      scores_failed_at: null,
    },
    games: [gameRow()],
    squares: grid(),
    winners: [],
    lastClaim: null,
    ...over,
  }
}

function fakeStore(w: World) {
  const updates: Array<{ id: string; patch: GamePatch }> = []
  const replaced: Array<{ gameId: string; winners: WinnerInsert[] }> = []
  /** Each write of "the last check failed at", null when it worked again */
  const marks: Array<string | null> = []
  const store: ScoreStore = {
    getPool: async () => w.pool,
    getGames: async () => w.games,
    claim: async (_id, now, intervalMs) => {
      if (w.lastClaim && now.getTime() - w.lastClaim.getTime() < intervalMs) return false
      w.lastClaim = now
      return true
    },
    markFailed: async (_id, at) => {
      marks.push(at)
      w.pool = { ...w.pool!, scores_failed_at: at }
    },
    updateGame: async (id, patch) => {
      updates.push({ id, patch })
      w.games = w.games.map((g) => (g.id === id ? { ...g, ...patch } : g))
    },
    getSquares: async () => w.squares,
    getWinners: async () => w.winners,
    replaceWinners: async (gameId, winners) => {
      replaced.push({ gameId, winners })
      w.winners = [
        ...w.winners.filter((x) => x.sq_game_id !== gameId),
        ...winners.map((x) => ({ sq_game_id: gameId, square_id: x.square_id, win_type: x.win_type })),
      ]
    },
  }
  return { store, updates, replaced, marks }
}

const deps = (games: PostseasonGame[]) => {
  const fetchGames = vi.fn(async () => games)
  return { fetchGames, now: () => NOW }
}

describe('refreshBowlSeasonScores', () => {
  it('does nothing for a pool whose scores do not come from ESPN', async () => {
    const w = world()
    w.pool!.event_type = 'single_game'
    const { store, updates } = fakeStore(w)
    const d = deps([])
    expect(await refreshBowlSeasonScores(store, 'sq1', d)).toMatchObject({ reason: 'not_espn_pool' })
    expect(d.fetchGames).not.toHaveBeenCalled()
    expect(updates).toEqual([])
  })

  it('does nothing once the pool is completed', async () => {
    const w = world()
    w.pool!.pool_status = 'completed'
    const { store } = fakeStore(w)
    const d = deps([])
    expect(await refreshBowlSeasonScores(store, 'sq1', d)).toMatchObject({ reason: 'completed' })
    expect(d.fetchGames).not.toHaveBeenCalled()
  })

  it('does not call ESPN, or even claim, when no game is due', async () => {
    const w = world({ games: [gameRow({ game_time: '2026-12-26T17:00:00.000Z' })] })
    const { store } = fakeStore(w)
    const d = deps([])
    expect(await refreshBowlSeasonScores(store, 'sq1', d)).toMatchObject({ reason: 'nothing_due' })
    expect(d.fetchGames).not.toHaveBeenCalled()
    expect(w.lastClaim).toBeNull()
  })

  it('looks up a playoff team that is still TBD, though no game is close to kickoff', async () => {
    const semifinal = {
      espn_game_id: '500',
      round: 'cfp_sf',
      game_name: 'Capital One Orange Bowl',
      game_time: '2027-01-15T00:30:00.000Z',
    }
    const w = world({ games: [gameRow({ ...semifinal, home_team: 'TBD', away_team: 'TBD' })] })
    const { store, updates } = fakeStore(w)
    const d = deps([espnGame({ ...semifinal, round: 'cfp_sf', home_team: 'Georgia', away_team: 'TBD' })])
    expect(await refreshBowlSeasonScores(store, 'sq1', d)).toMatchObject({ reason: 'ok', gamesUpdated: 1 })
    expect(d.fetchGames).toHaveBeenCalledTimes(1)
    // the same row gets the team; nothing is started or scored
    expect(updates).toEqual([{ id: 'g1', patch: { home_team: 'Georgia' } }])
  })

  it('asks ESPN about TBD teams once per half hour, not on every view', async () => {
    const tbd = gameRow({ home_team: 'TBD', away_team: 'TBD', game_time: '2027-01-15T00:30:00.000Z' })
    const run = async (lastSynced: string) => {
      const w = world({ games: [tbd] })
      w.pool = { ...w.pool!, numbers_locked: false, scores_synced_at: lastSynced }
      const d = deps([espnGame({ home_team: 'TBD', away_team: 'TBD', game_time: tbd.game_time! })])
      const result = await refreshBowlSeasonScores(fakeStore(w).store, 'sq1', d)
      return { reason: result.reason, calls: d.fetchGames.mock.calls.length }
    }
    // NOW is 18:00:00Z: 17:59 is the half hour before, 18:00 is this one
    expect(await run('2026-12-19T17:59:00.000Z')).toEqual({ reason: 'ok', calls: 1 })
    expect(await run('2026-12-19T18:00:00.000Z')).toEqual({ reason: 'nothing_due', calls: 0 })
  })

  it('makes one ESPN call for a burst of views', async () => {
    const w = world()
    const { store } = fakeStore(w)
    const d = deps([espnGame({ status: 'in_progress', home_score: 7, away_score: 3, period: 1, clock: '5:00' })])
    const results = await Promise.all([
      refreshBowlSeasonScores(store, 'sq1', d),
      refreshBowlSeasonScores(store, 'sq1', d),
      refreshBowlSeasonScores(store, 'sq1', d),
    ])
    expect(d.fetchGames).toHaveBeenCalledTimes(1)
    expect(results.map((r) => r.reason).sort()).toEqual(['ok', 'throttled', 'throttled'])
  })

  it('refreshes again once the interval has passed', async () => {
    const w = world({ lastClaim: new Date(NOW.getTime() - 61_000) })
    const { store } = fakeStore(w)
    const d = deps([espnGame({ status: 'in_progress', home_score: 7, away_score: 3 })])
    expect(await refreshBowlSeasonScores(store, 'sq1', d)).toMatchObject({ reason: 'ok', gamesUpdated: 1 })
  })

  it('updates a live game and records no winner for the running score', async () => {
    const w = world()
    const { store, updates, replaced } = fakeStore(w)
    const d = deps([espnGame({ status: 'in_progress', home_score: 7, away_score: 3, period: 1, clock: '5:00' })])
    const result = await refreshBowlSeasonScores(store, 'sq1', d)
    expect(result).toEqual({ reason: 'ok', gamesUpdated: 1, winnersUpdated: 0 })
    expect(updates[0].patch).toMatchObject({ status: 'in_progress', home_score: 7, away_score: 3 })
    expect(replaced).toEqual([])
  })

  it('records forward and reverse winners when a game goes final', async () => {
    const w = world({ games: [gameRow({ status: 'in_progress', home_score: 14, away_score: 10 })] })
    const { store, replaced } = fakeStore(w)
    const d = deps([espnGame({ status: 'final', home_score: 27, away_score: 13, period: 4 })])
    const result = await refreshBowlSeasonScores(store, 'sq1', d)
    expect(result).toMatchObject({ gamesUpdated: 1, winnersUpdated: 1 })
    expect(replaced).toEqual([
      {
        gameId: 'g1',
        winners: [
          { square_id: 'sq-7-3', win_type: 'normal', winner_name: 'P73' },
          { square_id: 'sq-3-7', win_type: 'reverse', winner_name: 'P37' },
        ],
      },
    ])
  })

  it('records a halftime winner at the half only for a game that pays halftime', async () => {
    const live = { status: 'in_progress' as const, home_score: 10, away_score: 3 }
    const half = espnGame({ ...live, period: 3, clock: '15:00', halftime_home_score: 10, halftime_away_score: 3 })

    const paying = world({ games: [gameRow({ ...live, pays_halftime: true })] })
    const a = fakeStore(paying)
    await refreshBowlSeasonScores(a.store, 'sq1', deps([half]))
    expect(a.replaced[0].winners.map((x) => x.win_type)).toEqual(['halftime', 'halftime_reverse'])

    const finalOnly = world({ games: [gameRow({ ...live, pays_halftime: false })] })
    const b = fakeStore(finalOnly)
    await refreshBowlSeasonScores(b.store, 'sq1', deps([half]))
    expect(b.replaced).toEqual([])
    // the halftime score is still stored, so the switch could be honored after the fact
    expect(finalOnly.games[0]).toMatchObject({ halftime_home_score: 10, halftime_away_score: 3 })
  })

  it('does not rewrite winners that are already right', async () => {
    const w = world({
      games: [gameRow({ status: 'in_progress', home_score: 27, away_score: 13 })],
      winners: [],
    })
    const first = fakeStore(w)
    await refreshBowlSeasonScores(first.store, 'sq1', deps([espnGame({ status: 'final', home_score: 27, away_score: 13 })]))
    expect(first.replaced).toHaveLength(1)

    w.lastClaim = null
    const second = fakeStore(w)
    const result = await refreshBowlSeasonScores(second.store, 'sq1', deps([]))
    expect(result).toMatchObject({ winnersUpdated: 0 })
    expect(second.replaced).toEqual([])
  })

  it('records no winners while numbers are not locked, then catches up without ESPN', async () => {
    const w = world({ games: [gameRow({ status: 'in_progress', home_score: 14, away_score: 10 })] })
    w.pool = { ...w.pool!, numbers_locked: false, row_numbers: null, col_numbers: null }
    const before = fakeStore(w)
    await refreshBowlSeasonScores(before.store, 'sq1', deps([espnGame({ status: 'final', home_score: 27, away_score: 13 })]))
    expect(w.games[0].status).toBe('final')
    expect(before.replaced).toEqual([])

    w.pool = { ...w.pool!, numbers_locked: true, row_numbers: ROWS, col_numbers: ROWS }
    w.lastClaim = null
    const after = fakeStore(w)
    const d = deps([])
    const result = await refreshBowlSeasonScores(after.store, 'sq1', d)
    expect(d.fetchGames).not.toHaveBeenCalled()
    expect(result).toMatchObject({ reason: 'ok', winnersUpdated: 1 })
  })

  it('never scores or pays a game that was left out', async () => {
    const w = world({ games: [gameRow({ included: false })] })
    const { store, updates, replaced } = fakeStore(w)
    const d = deps([espnGame({ status: 'final', home_score: 27, away_score: 13 })])
    expect(await refreshBowlSeasonScores(store, 'sq1', d)).toMatchObject({ reason: 'nothing_due' })
    expect(updates).toEqual([])
    expect(replaced).toEqual([])
  })

  it('still settles winners from saved scores when ESPN is down', async () => {
    const w = world({
      games: [
        gameRow({ id: 'done', espn_game_id: '1', status: 'final', home_score: 20, away_score: 17 }),
        gameRow({ id: 'live', espn_game_id: '2', status: 'in_progress', home_score: 3, away_score: 0 }),
      ],
    })
    const { store, replaced } = fakeStore(w)
    const result = await refreshBowlSeasonScores(store, 'sq1', {
      now: () => NOW,
      fetchGames: async () => {
        throw new Error('ESPN 503')
      },
    })
    expect(result).toEqual({ reason: 'espn_failed', gamesUpdated: 0, winnersUpdated: 1 })
    expect(replaced[0].gameId).toBe('done')
  })
})

describe('a reply that leaves the score out', () => {
  it('College Football: the running score stays', async () => {
    const { store, updates } = fakeStore(world({ games: [gameRow({ status: 'in_progress', home_score: 17, away_score: 10 })] }))
    await refreshBowlSeasonScores(store, 'sq1', deps([espnGame({ status: 'in_progress', home_score: null, away_score: null, period: 4 })]))
    expect(updates).toHaveLength(1)
    expect(updates[0].patch).not.toHaveProperty('home_score')
    expect(updates[0].patch).not.toHaveProperty('away_score')
  })

  it('NFL playoffs: the running score stays', async () => {
    const { store, updates } = fakeStore(nflWorld([nflGame({ status: 'in_progress', home_score: 17, away_score: 10 })]))
    await refreshBowlSeasonScores(store, 'sq1', byId({ '401': snapshot({ homeScore: null, awayScore: 10 }) }))
    expect(updates).toHaveLength(1)
    expect(updates[0].patch).not.toHaveProperty('home_score')
    expect(updates[0].patch).not.toHaveProperty('away_score')
  })

  it('a pool that cannot be read says so in the log, never silently', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: null, error: { message: 'column does not exist' } }) }
    expect(await supabaseScoreStore({ from: () => chain } as never).getPool('sq1')).toBeNull()
    expect(log.mock.calls.flat().join(' ')).toContain('column does not exist')
    log.mockRestore()
  })
})

describe('a check that failed is kept until one works', () => {
  const live = { status: 'in_progress' as const, home_score: 7, away_score: 3 }
  const later = (w: World) => { w.lastClaim = null }

  it('College Football: marked when ESPN is down, cleared by the next good reply, and written only when it changes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = world()
    const { store, marks } = fakeStore(w)
    const down = { now: () => NOW, fetchGames: async () => { throw new Error('ESPN 503') } }
    await refreshBowlSeasonScores(store, 'sq1', down)
    expect(marks).toEqual([NOW.toISOString()])
    later(w)
    await refreshBowlSeasonScores(store, 'sq1', deps([espnGame(live)]))
    later(w)
    await refreshBowlSeasonScores(store, 'sq1', deps([espnGame(live)]))
    expect(marks).toEqual([NOW.toISOString(), null])
    vi.restoreAllMocks()
  })

  it.each([['nothing', []], ['none of the pool\'s games', [espnGame({ espn_game_id: '999' })]]])(
    'College Football: a reply listing %s is a failed check', async (_what, games) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { store, updates, marks } = fakeStore(world())
      expect(await refreshBowlSeasonScores(store, 'sq1', deps(games))).toMatchObject({ reason: 'espn_failed' })
      expect(updates).toEqual([])
      expect(marks).toEqual([NOW.toISOString()])
      vi.restoreAllMocks()
    })

  it('a view that only settles winners, without asking ESPN, leaves the mark alone', async () => {
    const w = world({ games: [gameRow({ status: 'final', home_score: 20, away_score: 17 })] })
    w.pool = { ...w.pool!, scores_failed_at: '2026-12-19T17:00:00.000Z' }
    const { store, marks } = fakeStore(w)
    await refreshBowlSeasonScores(store, 'sq1', { now: () => NOW, fetchGames: vi.fn() })
    expect(marks).toEqual([])
  })

  it('NFL playoffs: marked when ESPN does not know a game', async () => {
    const { store, marks } = fakeStore(nflWorld([nflGame({ status: 'in_progress' })]))
    await refreshBowlSeasonScores(store, 'sq1', byId({}))
    expect(marks).toEqual([NOW.toISOString()])
  })
})

// NFL playoffs and March Madness pools: each linked game that is live or due is
// read from ESPN by its id (the per-game summary), not from a season scoreboard
function snapshot(over: Partial<EspnGameSnapshot> = {}): EspnGameSnapshot {
  return {
    espnGameId: '401',
    homeTeam: 'Kansas City Chiefs',
    awayTeam: 'Buffalo Bills',
    homeScore: 14,
    awayScore: 10,
    q1HomeScore: 7,
    q1AwayScore: 3,
    halftimeHomeScore: null,
    halftimeAwayScore: null,
    q3HomeScore: null,
    q3AwayScore: null,
    status: 'in_progress',
    canceled: false,
    isHalftime: false,
    period: 2,
    clock: '4:12',
    gameTime: null,
    ...over,
  }
}

function nflWorld(games: BowlGameRow[], eventType = 'nfl_playoffs'): World {
  const w = world({ games })
  w.pool = { ...w.pool!, event_type: eventType, mode: 'full_playoff' }
  return w
}

const nflGame = (over: Partial<BowlGameRow> = {}) =>
  gameRow({ espn_game_id: '401', game_name: 'AFC Divisional', round: 'divisional', home_team: 'Kansas City Chiefs', away_team: 'Buffalo Bills', ...over })

const byId = (replies: Record<string, EspnGameSnapshot | null | Error>) => {
  const fetchGameById = vi.fn(async (_sport: string, espnGameId: string) => {
    const reply = replies[espnGameId]
    if (reply instanceof Error) throw reply
    return reply ?? null
  })
  const fetchGames = vi.fn(async () => [] as PostseasonGame[])
  return { fetchGameById, fetchGames, now: () => NOW }
}

describe('refreshBowlSeasonScores for an NFL playoffs or March Madness pool', () => {
  it('refreshes a live linked game from ESPN by its id and records its winners', async () => {
    const w = nflWorld([nflGame({ status: 'in_progress', home_score: 14, away_score: 10, current_period: 4 })])
    const { store, updates, replaced } = fakeStore(w)
    const d = byId({ '401': snapshot({ status: 'final', homeScore: 27, awayScore: 13, period: 4, clock: '0:00' }) })
    const result = await refreshBowlSeasonScores(store, 'sq1', d)
    expect(result).toEqual({ reason: 'ok', gamesUpdated: 1, winnersUpdated: 1 })
    expect(d.fetchGameById).toHaveBeenCalledWith('nfl', '401')
    expect(d.fetchGames).not.toHaveBeenCalled()
    expect(updates).toEqual([
      {
        id: 'g1',
        patch: { status: 'final', home_score: 27, away_score: 13, current_clock: '0:00', q1_home_score: 7, q1_away_score: 3 },
      },
    ])
    expect(replaced).toEqual([
      {
        gameId: 'g1',
        winners: [
          { square_id: 'sq-7-3', win_type: 'normal', winner_name: 'P73' },
          { square_id: 'sq-3-7', win_type: 'reverse', winner_name: 'P37' },
        ],
      },
    ])
  })

  it('asks the college basketball summary for a March Madness pool', async () => {
    const w = nflWorld([nflGame({ round: 'mm_r64', status: 'in_progress' })], 'march_madness')
    const d = byId({ '401': snapshot() })
    await refreshBowlSeasonScores(fakeStore(w).store, 'sq1', d)
    expect(d.fetchGameById).toHaveBeenCalledWith('ncaab', '401')
  })

  it('skips an unlinked game and asks ESPN only about linked games that are live or due', async () => {
    const w = nflWorld([
      nflGame({ id: 'unlinked', espn_game_id: null, status: 'in_progress' }),
      nflGame({ id: 'live', espn_game_id: '401', status: 'in_progress' }),
      nflGame({ id: 'later', espn_game_id: '402', game_time: '2026-12-20T18:00:00.000Z' }),
      nflGame({ id: 'done', espn_game_id: '403', status: 'final', home_score: 20, away_score: 17 }),
    ])
    const { store, updates } = fakeStore(w)
    const d = byId({ '401': snapshot({ homeScore: 21 }) })
    await refreshBowlSeasonScores(store, 'sq1', d)
    expect(d.fetchGameById.mock.calls).toEqual([['nfl', '401']])
    expect(updates.map((u) => u.id)).toEqual(['live'])
  })

  it('does not claim or call ESPN when the only live game is unlinked', async () => {
    const w = nflWorld([nflGame({ espn_game_id: null, status: 'in_progress' })])
    w.pool = { ...w.pool!, numbers_locked: false }
    const d = byId({})
    expect(await refreshBowlSeasonScores(fakeStore(w).store, 'sq1', d)).toMatchObject({ reason: 'nothing_due' })
    expect(d.fetchGameById).not.toHaveBeenCalled()
    expect(w.lastClaim).toBeNull()
  })

  it('takes a game due to kick off within five minutes, and not one further away', async () => {
    const soon = nflWorld([nflGame({ game_time: '2026-12-19T18:04:00.000Z' })])
    const d1 = byId({ '401': snapshot({ status: 'scheduled', homeScore: null, awayScore: null }) })
    await refreshBowlSeasonScores(fakeStore(soon).store, 'sq1', d1)
    expect(d1.fetchGameById).toHaveBeenCalledTimes(1)

    const later = nflWorld([nflGame({ game_time: '2026-12-19T18:06:00.000Z' })])
    const d2 = byId({})
    expect(await refreshBowlSeasonScores(fakeStore(later).store, 'sq1', d2)).toMatchObject({ reason: 'nothing_due' })
    expect(d2.fetchGameById).not.toHaveBeenCalled()
  })

  it('throttles a second call inside the minute', async () => {
    const w = nflWorld([nflGame({ status: 'in_progress' })])
    const { store } = fakeStore(w)
    const d = byId({ '401': snapshot() })
    expect(await refreshBowlSeasonScores(store, 'sq1', d)).toMatchObject({ reason: 'ok' })
    const again = { ...d, now: () => new Date(NOW.getTime() + 30_000) }
    expect(await refreshBowlSeasonScores(store, 'sq1', again)).toMatchObject({ reason: 'throttled' })
    expect(d.fetchGameById).toHaveBeenCalledTimes(1)
  })

  it('skips a single-game pool', async () => {
    const singleGame = nflWorld([nflGame({ status: 'in_progress' })], 'single_game')
    singleGame.pool = { ...singleGame.pool!, mode: 'single_game' }
    const d = byId({ '401': snapshot() })
    expect(await refreshBowlSeasonScores(fakeStore(singleGame).store, 'sq1', d)).toMatchObject({
      reason: 'not_espn_pool',
    })
    expect(d.fetchGameById).not.toHaveBeenCalled()
    expect(singleGame.lastClaim).toBeNull()

    // A single-game pool is skipped by its mode, whatever its event type says
    const legacy = nflWorld([nflGame({ status: 'in_progress' })])
    legacy.pool = { ...legacy.pool!, mode: 'single_game' }
    expect(await refreshBowlSeasonScores(fakeStore(legacy).store, 'sq1', d)).toMatchObject({
      reason: 'not_espn_pool',
    })
    expect(d.fetchGameById).not.toHaveBeenCalled()
  })

  it('never moves a live game back to scheduled', async () => {
    const w = nflWorld([nflGame({ status: 'in_progress', home_score: 14, away_score: 10 })])
    const { store, updates } = fakeStore(w)
    const d = byId({ '401': snapshot({ status: 'scheduled', homeScore: null, awayScore: null, period: null }) })
    expect(await refreshBowlSeasonScores(store, 'sq1', d)).toMatchObject({ reason: 'ok', gamesUpdated: 0 })
    expect(updates).toEqual([])
    expect(w.games[0].status).toBe('in_progress')
  })

  it('records no halftime winner during the second quarter, and records it at the half', async () => {
    const w = nflWorld([nflGame({ round: 'super_bowl', status: 'in_progress', pays_halftime: true })])
    const { store, replaced } = fakeStore(w)
    // ESPN's reader gives no halftime score in Q2; a stray one is still not taken
    await refreshBowlSeasonScores(store, 'sq1', byId({ '401': snapshot({ halftimeHomeScore: 14, halftimeAwayScore: 10 }) }))
    expect(w.games[0].halftime_home_score).toBeNull()
    expect(replaced).toEqual([])

    w.lastClaim = null
    const half = snapshot({ isHalftime: true, halftimeHomeScore: 17, halftimeAwayScore: 10 })
    await refreshBowlSeasonScores(store, 'sq1', byId({ '401': half }))
    expect(w.games[0]).toMatchObject({ halftime_home_score: 17, halftime_away_score: 10 })
    expect(replaced.map((r) => r.winners.map((x) => x.win_type))).toEqual([['halftime', 'halftime_reverse']])
  })

  it('records no winners while numbers are not locked', async () => {
    const w = nflWorld([nflGame({ status: 'in_progress' })])
    w.pool = { ...w.pool!, numbers_locked: false, row_numbers: null, col_numbers: null }
    const { store, replaced } = fakeStore(w)
    const d = byId({ '401': snapshot({ status: 'final', homeScore: 27, awayScore: 13 }) })
    expect(await refreshBowlSeasonScores(store, 'sq1', d)).toMatchObject({ gamesUpdated: 1, winnersUpdated: 0 })
    expect(w.games[0].status).toBe('final')
    expect(replaced).toEqual([])
  })

  it('corrects a reversed pair after kickoff in the same write as the scores', async () => {
    // Typed the other way round from ESPN: Chiefs at home on ESPN, Bills at home here
    const w = nflWorld([
      nflGame({ status: 'in_progress', home_team: 'Buffalo Bills', away_team: 'Kansas City Chiefs', home_score: 0, away_score: 0 }),
    ])
    const { store, updates, replaced } = fakeStore(w)
    const d = byId({ '401': snapshot({ status: 'final', homeScore: 21, awayScore: 10, period: 4, clock: '0:00' }) })
    await refreshBowlSeasonScores(store, 'sq1', d)
    expect(updates).toHaveLength(1)
    expect(updates[0].patch).toMatchObject({
      home_team: 'Kansas City Chiefs',
      home_score: 21,
      away_team: 'Buffalo Bills',
      away_score: 10,
    })
    // The winning square is the Chiefs' digit (1) on the rows, the Bills' (0) on the columns
    expect(replaced[0].winners[0]).toMatchObject({ square_id: 'sq-1-0', win_type: 'normal' })
  })

  it('names NFL teams by nickname, read through ESPN\'s real per-game reply', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => nflFinal }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      const w = nflWorld([
        nflGame({ espn_game_id: '401873096', status: 'in_progress', home_team: 'Chiefs', away_team: 'Rams' }),
      ])
      const { store, updates } = fakeStore(w)
      // No fetchGameById: the real by-id reader, on a stubbed fetch
      await refreshBowlSeasonScores(store, 'sq1', { now: () => NOW })
      expect(updates[0].patch).toMatchObject({ home_team: 'Rams', home_score: 10, away_team: 'Chiefs', away_score: 17 })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('resets the names to ESPN\'s order before kickoff, and writes no score or status', async () => {
    const w = nflWorld([
      nflGame({ game_time: '2026-12-19T18:04:00.000Z', home_team: 'Bills', away_team: 'Chiefs' }),
    ])
    const { store, updates } = fakeStore(w)
    const d = byId({ '401': snapshot({ status: 'scheduled', homeScore: null, awayScore: null, period: null, clock: null }) })
    await refreshBowlSeasonScores(store, 'sq1', d)
    expect(updates).toEqual([{ id: 'g1', patch: { home_team: 'Kansas City Chiefs', away_team: 'Buffalo Bills' } }])
    expect(w.games[0].status).toBe('scheduled')
  })

  it('keeps the typed names while ESPN still lists a side as TBD', async () => {
    const w = nflWorld([nflGame({ game_time: '2026-12-19T18:04:00.000Z', home_team: 'Bills', away_team: 'Chiefs' })])
    const { store, updates } = fakeStore(w)
    const d = byId({ '401': snapshot({ awayTeam: 'TBD', status: 'scheduled', homeScore: null, awayScore: null, period: null, clock: null }) })
    await refreshBowlSeasonScores(store, 'sq1', d)
    expect(updates).toEqual([])
  })

  it('still updates the other games when ESPN fails or does not know one', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = nflWorld([
      nflGame({ id: 'a', espn_game_id: '401', status: 'in_progress' }),
      nflGame({ id: 'b', espn_game_id: '402', status: 'in_progress' }),
      nflGame({ id: 'c', espn_game_id: '403', status: 'in_progress' }),
    ])
    const { store, updates } = fakeStore(w)
    const d = byId({ '401': new Error('ESPN 503'), '402': null, '403': snapshot({ espnGameId: '403', homeScore: 21 }) })
    const result = await refreshBowlSeasonScores(store, 'sq1', d)
    expect(result).toMatchObject({ reason: 'espn_failed', gamesUpdated: 1 })
    expect(updates.map((u) => u.id)).toEqual(['c'])
    vi.restoreAllMocks()
  })
})

// A linked game with no kickoff time (NFL playoff rows are created without one),
// or one ESPN still calls scheduled well past its kickoff, is asked about once per
// half-hour slot of the clock (keyed on the pool's sync stamp, as `teamFillDue` is)
describe('refreshBowlSeasonScores: kickoff times for linked NFL playoffs and March Madness games', () => {
  const scheduledReply = (over: Partial<EspnGameSnapshot> = {}) =>
    snapshot({ status: 'scheduled', homeScore: null, awayScore: null, q1HomeScore: null, q1AwayScore: null, period: null, clock: null, ...over })
  const at = (iso: string) => () => new Date(iso)

  it('an NFL row created with no kickoff time takes ESPN\'s, then refreshes at kickoff with no Sync now', async () => {
    // As create-pool-button creates it: no kickoff time; then linked to ESPN
    const w = nflWorld([nflGame({ game_time: null })])
    const { store, updates } = fakeStore(w)
    const kickoff = '2026-12-19T21:30:00.000Z'

    const first = byId({ '401': scheduledReply({ gameTime: kickoff }) })
    expect(await refreshBowlSeasonScores(store, 'sq1', first)).toMatchObject({ reason: 'ok', gamesUpdated: 1 })
    expect(updates).toEqual([{ id: 'g1', patch: { game_time: kickoff } }])
    w.pool = { ...w.pool!, scores_synced_at: NOW.toISOString() }

    // An hour before kickoff, in the same half-hour slot: nothing due
    const before = byId({})
    expect(await refreshBowlSeasonScores(store, 'sq1', { ...before, now: at('2026-12-19T18:20:00Z') })).toMatchObject({
      reason: 'nothing_due',
    })
    expect(before.fetchGameById).not.toHaveBeenCalled()

    // At kickoff a page view picks the game up by itself
    const live = byId({ '401': snapshot({ homeScore: 7, awayScore: 0, period: 1, clock: '9:00', q1HomeScore: null, q1AwayScore: null }) })
    w.pool = { ...w.pool!, scores_synced_at: '2026-12-19T21:29:00.000Z' }
    await refreshBowlSeasonScores(store, 'sq1', { ...live, now: at('2026-12-19T21:30:30Z') })
    expect(live.fetchGameById).toHaveBeenCalledWith('nfl', '401')
    expect(w.games[0]).toMatchObject({ status: 'in_progress', home_score: 7, away_score: 0 })
  })

  it('a linked row with no kickoff time is asked about once per half hour: not every minute, and not never', async () => {
    const run = async (lastSynced: string | null, games = [nflGame({ game_time: null })]) => {
      const w = nflWorld(games)
      w.pool = { ...w.pool!, numbers_locked: false, scores_synced_at: lastSynced }
      const d = byId({ '401': scheduledReply(), '402': snapshot({ espnGameId: '402' }) })
      const result = await refreshBowlSeasonScores(fakeStore(w).store, 'sq1', d)
      return { reason: result.reason, asked: d.fetchGameById.mock.calls.map((c) => c[1]) }
    }
    // NOW is 18:00:00Z: never synced, or last synced in the half hour before, asks
    expect(await run(null)).toEqual({ reason: 'ok', asked: ['401'] })
    expect(await run('2026-12-19T17:59:00.000Z')).toEqual({ reason: 'ok', asked: ['401'] })
    // Synced in this half hour already: not asked again
    expect(await run('2026-12-19T18:00:00.000Z')).toEqual({ reason: 'nothing_due', asked: [] })
    // Another game live every minute does not drag it along
    const withLive = [nflGame({ game_time: null }), nflGame({ id: 'g2', espn_game_id: '402', status: 'in_progress' })]
    expect(await run('2026-12-19T18:00:00.000Z', withLive)).toEqual({ reason: 'ok', asked: ['402'] })
  })

  it('a game ESPN still calls scheduled 45 minutes after its kickoff is asked about on the half hour only', async () => {
    const run = async (gameTime: string, lastSynced: string) => {
      const w = nflWorld([nflGame({ game_time: gameTime })])
      w.pool = { ...w.pool!, numbers_locked: false, scores_synced_at: lastSynced }
      const d = byId({ '401': scheduledReply({ gameTime }) })
      const result = await refreshBowlSeasonScores(fakeStore(w).store, 'sq1', d)
      return { reason: result.reason, calls: d.fetchGameById.mock.calls.length }
    }
    // Postponed or delayed: 45 minutes past kickoff
    expect(await run('2026-12-19T17:15:00.000Z', '2026-12-19T17:59:00.000Z')).toEqual({ reason: 'ok', calls: 1 })
    expect(await run('2026-12-19T17:15:00.000Z', '2026-12-19T18:00:00.000Z')).toEqual({ reason: 'nothing_due', calls: 0 })
    // 20 minutes past kickoff it is still asked about every minute
    expect(await run('2026-12-19T17:40:00.000Z', '2026-12-19T18:00:00.000Z')).toEqual({ reason: 'ok', calls: 1 })
  })

  it('a scheduled reply with a new kickoff time moves the game; the same instant written another way does not', async () => {
    const moved = nflWorld([nflGame({ game_time: '2026-12-19T18:04:00+00:00' })])
    const a = fakeStore(moved)
    await refreshBowlSeasonScores(a.store, 'sq1', byId({ '401': scheduledReply({ gameTime: '2026-12-19T19:00:00.000Z' }) }))
    expect(a.updates).toEqual([{ id: 'g1', patch: { game_time: '2026-12-19T19:00:00.000Z' } }])

    const same = nflWorld([nflGame({ game_time: '2026-12-19T18:04:00+00:00' })])
    const b = fakeStore(same)
    await refreshBowlSeasonScores(b.store, 'sq1', byId({ '401': scheduledReply({ gameTime: '2026-12-19T18:04:00.000Z' }) }))
    expect(b.updates).toEqual([])

    // ESPN sending no time never clears the one the row has
    const none = nflWorld([nflGame({ game_time: '2026-12-19T18:04:00+00:00' })])
    const c = fakeStore(none)
    await refreshBowlSeasonScores(c.store, 'sq1', byId({ '401': scheduledReply({ gameTime: null }) }))
    expect(c.updates).toEqual([])
  })

  it('a slow-slot game ESPN does not know is reported as failed only when it is actually asked about', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const run = async (lastSynced: string) => {
      const w = nflWorld([
        nflGame({ id: 'unknown', espn_game_id: '409', game_time: null }),
        nflGame({ id: 'live', espn_game_id: '401', status: 'in_progress' }),
      ])
      w.pool = { ...w.pool!, numbers_locked: false, scores_synced_at: lastSynced }
      return (await refreshBowlSeasonScores(fakeStore(w).store, 'sq1', byId({ '401': snapshot(), '409': null }))).reason
    }
    expect(await run('2026-12-19T18:00:00.000Z')).toBe('ok')
    expect(await run('2026-12-19T17:59:00.000Z')).toBe('espn_failed')
    vi.restoreAllMocks()
  })
})

describe('a pool on a 5×5 grid', () => {
  it('settles a finished game on the pool\'s own squares', async () => {
    const w = world({ games: [gameRow({ status: 'final', home_score: 27, away_score: 13 })] })
    w.pool = { ...w.pool!, grid_size: 5 }
    w.squares = Array.from({ length: 25 }, (_, i) => ({ id: `five-${Math.floor(i / 5)}-${i % 5}`, row_index: Math.floor(i / 5), col_index: i % 5, participant_name: `F${i}` }))
    const { store, replaced } = fakeStore(w)
    await refreshBowlSeasonScores(store, 'sq1', { now: () => NOW, fetchGames: vi.fn() })
    expect(replaced.map((r) => r.winners.map((x) => [x.win_type, x.square_id]))).toEqual([[['normal', 'five-3-1'], ['reverse', 'five-1-3']]])
  })

  it.each([5, 10])('reads the size of a %i-wide pool from the database', async (size) => {
    const asked: string[] = []
    const row = { id: 'sq1', pool_id: 'p1', event_type: 'custom', grid_size: size, row_numbers: ROWS, col_numbers: ROWS, numbers_locked: true, status: 'locked' }
    const chain = { select: (c: string) => { asked.push(c); return chain }, eq: () => chain, maybeSingle: async () => ({ data: row }) }
    expect((await supabaseScoreStore({ from: () => chain } as never).getPool('sq1'))?.grid_size).toBe(size)
    expect(asked[0]).toContain('grid_size')
  })
})
