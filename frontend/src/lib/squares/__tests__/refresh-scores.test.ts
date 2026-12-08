import { describe, it, expect, vi } from 'vitest'
import {
  refreshBowlSeasonScores,
  type PoolForRefresh,
  type RecordedWinner,
  type ScoreStore,
} from '../refresh-scores'
import type { BowlGameRow, GamePatch } from '../bowl-season'
import type { PostseasonGame } from '../espn-postseason'
import type { WinnerSquare } from '../game-winners'
import type { WinnerInsert } from '../winners'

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
      reverse_scoring: true,
      scores_synced_at: null,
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
  const store: ScoreStore = {
    getPool: async () => w.pool,
    getGames: async () => w.games,
    claim: async (_id, now, intervalMs) => {
      if (w.lastClaim && now.getTime() - w.lastClaim.getTime() < intervalMs) return false
      w.lastClaim = now
      return true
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
  return { store, updates, replaced }
}

const deps = (games: PostseasonGame[]) => {
  const fetchGames = vi.fn(async () => games)
  return { fetchGames, now: () => NOW }
}

describe('refreshBowlSeasonScores', () => {
  it('does nothing for a pool that is not a bowl-season pool', async () => {
    const w = world()
    w.pool!.event_type = 'nfl_playoffs'
    const { store, updates } = fakeStore(w)
    const d = deps([])
    expect(await refreshBowlSeasonScores(store, 'sq1', d)).toMatchObject({ reason: 'not_bowl_season' })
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
      const d = deps([])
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
