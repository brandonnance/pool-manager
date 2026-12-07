import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { BowlGameRow } from '../sync'
import type { Seeds, TeamSnap } from '../bracket'
import { pool, recordingAdmin } from './helpers'

vi.mock('../server', async importActual => ({ ...(await importActual<typeof import('../server')>()), lazySyncBowlPool: vi.fn() }))
vi.mock('../background-sync', () => ({ refreshBowlPoolInBackground: vi.fn() }))

import { isBowlPoolOver, lazySyncBowlPool, type Admin } from '../server'
import { refreshBowlPoolInBackground } from '../background-sync'
import { assembleBoard, BOARD_ENTRIES_TTL_MS, clearBoardEntriesCache, entryStandings, loadBoard, type BoardEntryRow, type BoardLoad } from '../board'
import { standings } from '../scoring'

const sync = vi.mocked(lazySyncBowlPool)
const refresh = vi.mocked(refreshBowlPoolInBackground)

const team = (id: string): TeamSnap => ({ id, abbr: id.toUpperCase(), name: `Team ${id}`, rank: null, logo: null })
const ENTRANT_EMAIL = 'pat.person@example.com'
const ENTRANT_NAME = 'Patricia Personson'
const ENTRANT_TOKEN = 'tok_0123456789abcdef0123456789abcdef'
const ENTRANT_ID = 'entrant-uuid-777'

function game(over: Partial<BowlGameRow> & { id: string }): BowlGameRow {
  return {
    away_score: null, away_team: team('b') as never, bowl_pool_id: 'p1', bracket_slot: null, clock: null,
    espn_event_id: null, home_score: null, home_team: team('a') as never, included: true,
    kickoff_at: '2026-12-20T17:00:00Z', kickoff_tbd: false, last_synced_at: null, name: 'Some Bowl',
    odds_details: null, odds_provider: null, pending_change: null, period: null, reopened_at: null,
    round: 'bowl', status: 'scheduled', void_reason: null, voided: false, ...over,
  }
}

const seeds = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, team(`s${i + 1}`)])) as unknown as Seeds
const lockedPool = pool({ lock_at: '2026-12-12T17:00:00.000Z', entries_open: true, playoff_seeds: seeds as never, last_synced_at: '2026-12-13T00:00:00Z', season_year: 2026 })
const entry = (id: string, name: string, picks: Array<[string, string]> = []): BoardEntryRow => ({
  id, entry_name: name, tiebreaker: 50, picks: picks.map(([game_id, team_id]) => ({ game_id, team_id })),
})

describe('assembleBoard', () => {
  const base = { pool: lockedPool, poolName: 'Office Pool' }

  it('lists included games in kickoff order with unscheduled playoff rows last', () => {
    const games = [
      game({ id: 'sf', round: 'sf', bracket_slot: 'SFB', name: 'Semifinal B', kickoff_at: null, home_team: null, away_team: null }),
      game({ id: 'late', name: 'Late Bowl', kickoff_at: '2026-12-30T01:00:00Z' }),
      game({ id: 'qf', round: 'qf', bracket_slot: 'QFA', name: 'Quarterfinal A', kickoff_at: null, home_team: null, away_team: null }),
      game({ id: 'early-b', name: 'B Bowl', kickoff_at: '2026-12-20T17:00:00Z' }),
      game({ id: 'early-a', name: 'A Bowl', kickoff_at: '2026-12-20T17:00:00Z' }),
    ]
    const board = assembleBoard({ ...base, games, entries: [] })
    expect(board.games.map(g => g.id)).toEqual(['early-a', 'early-b', 'late', 'qf', 'sf'])
    expect(board.games[3]).toMatchObject({ slot: 'QFA', home: null, away: null, kickoffAt: null })
  })

  it('leaves out dropped games and any pick on them', () => {
    const games = [game({ id: 'g1' }), game({ id: 'dropped', included: false })]
    const board = assembleBoard({ ...base, games, entries: [entry('e1', 'Alpha', [['g1', 'a'], ['dropped', 'a']])] })
    expect(board.games.map(g => g.id)).toEqual(['g1'])
    expect(board.entries[0].picks).toEqual({ g1: 'a' })
  })

  it('keeps a voided game, flagged, with its reason', () => {
    const board = assembleBoard({ ...base, games: [game({ id: 'v', voided: true, void_reason: 'Canceled' })], entries: [] })
    expect(board.games[0]).toMatchObject({ id: 'v', voided: true, voidReason: 'Canceled' })
  })

  it('carries every team on the board and the 12 seeds in `teams`', () => {
    const games = [game({ id: 'g1', home_team: team('x') as never, away_team: team('y') as never })]
    const board = assembleBoard({ ...base, games, entries: [] })
    expect(board.teams.x).toEqual({ abbr: 'X', name: 'Team x' })
    expect(board.teams.y).toEqual({ abbr: 'Y', name: 'Team y' })
    for (let i = 1; i <= 12; i++) expect(board.teams[`s${i}`]).toEqual({ abbr: `S${i}`, name: `Team s${i}` })
  })

  it('carries the pool facts and each game as the scoring code reads it', () => {
    const board = assembleBoard({ ...base, games: [game({ id: 'g1', status: 'in_progress', home_score: 10, away_score: 7, period: 3, clock: '4:12' })], entries: [] })
    expect(board).toMatchObject({ poolName: 'Office Pool', slug: 'slug', seasonYear: 2026, lockAt: '2026-12-12T17:00:00.000Z', syncedAt: '2026-12-13T00:00:00Z' })
    expect(board.games[0]).toMatchObject({ status: 'in_progress', homeScore: 10, awayScore: 7, period: 3, clock: '4:12', home: { id: 'a' }, away: { id: 'b' } })
  })

  it('orders entries by name', () => {
    const board = assembleBoard({ ...base, games: [], entries: [entry('2', 'Zed'), entry('1', 'alpha')] })
    expect(board.entries.map(e => e.name)).toEqual(['alpha', 'Zed'])
  })

  it('compares names and ids in one fixed locale (en)', () => {
    const compare = vi.spyOn(String.prototype, 'localeCompare')
    try {
      assembleBoard({
        ...base,
        games: [
          game({ id: 'b', name: 'B Bowl' }), game({ id: 'a', name: 'A Bowl' }),
          game({ id: 'q2', round: 'qf', bracket_slot: null, name: 'Quarterfinal 2', kickoff_at: null }),
          game({ id: 'q1', round: 'qf', bracket_slot: null, name: 'Quarterfinal 1', kickoff_at: null }),
        ],
        entries: [entry('2', 'Same'), entry('1', 'Same'), entry('3', 'Émile')],
      })
      expect(compare.mock.calls.length).toBeGreaterThanOrEqual(3)
      for (const call of compare.mock.calls) expect(call[1]).toBe('en')
    } finally {
      compare.mockRestore()
    }
  })

  const dirty = () => assembleBoard({
    ...base,
    games: [game({ id: 'g1' })],
    entries: [{ ...entry('e1', 'Pat Picks', [['g1', 'a']]), entrant_id: ENTRANT_ID, email: ENTRANT_EMAIL, name: ENTRANT_NAME, access_token: ENTRANT_TOKEN, active: false } as BoardEntryRow],
  })

  it('gives each entry exactly id, name, tiebreaker and picks', () => {
    for (const e of dirty().entries) expect(Object.keys(e).sort()).toEqual(['id', 'name', 'picks', 'tiebreaker'])
  })

  it('never carries a person: no email, token or entrant id anywhere in the payload', () => {
    const text = JSON.stringify(dirty())
    for (const needle of [ENTRANT_EMAIL, ENTRANT_NAME, ENTRANT_TOKEN, ENTRANT_ID, 'entrant', 'email', 'token', 'active']) expect(text).not.toContain(needle)
  })
})

describe('loadBoard', () => {
  const NOW_LOCKED = new Date('2026-12-13T12:00:00Z')
  const poolsRow = { id: 'pool-1', name: 'Office Pool', status: 'open' }
  const entries = [
    { id: 'e1', entry_name: 'One', tiebreaker: 40, bowl_picks: [{ game_id: 'g1', team_id: 'a' }] },
    { id: 'e2', entry_name: 'Two (turned off)', tiebreaker: 41, bowl_picks: [] },
  ]
  let errSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    // Each test starts with no pool's entries held in memory.
    clearBoardEntriesCache()
    sync.mockReset()
    refresh.mockReset()
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => errSpy.mockRestore())

  it('returns not_locked before the lock and never reads entries or picks', async () => {
    const admin = recordingAdmin({ pool: lockedPool, games: [game({ id: 'g1' })], poolsRow, entries })
    const res = await loadBoard(admin as never, 'slug', new Date('2026-12-01T00:00:00Z'))
    expect(res).toEqual({ state: 'not_locked', entryState: 'open' })
    expect(admin.reads).not.toContain('bowl_entries')
    expect(admin.reads).not.toContain('bowl_picks')
    expect(sync).not.toHaveBeenCalled()
  })

  it('returns null for an unknown slug', async () => {
    const admin = recordingAdmin({ pool: lockedPool, games: [], poolsRow, unknownSlug: true })
    expect(await loadBoard(admin as never, 'nope', NOW_LOCKED)).toBeNull()
  })

  it('includes the entries of a person who was turned off', async () => {
    // The read never filters on the entrant's `active` flag; the fake returns every row it is given.
    const admin = recordingAdmin({ pool: lockedPool, games: [game({ id: 'g1' })], poolsRow, entries })
    const res = await loadBoard(admin as never, 'slug', NOW_LOCKED)
    expect(res?.state).toBe('locked')
    if (res?.state !== 'locked') return
    expect(res.board.entries.map(e => e.name)).toEqual(['One', 'Two (turned off)'])
    expect(res.board.entries[0].picks).toEqual({ g1: 'a' })
  })

  it('reads every page of entries', async () => {
    const many = Array.from({ length: 450 }, (_, i) => ({ id: `e${i}`, entry_name: `E${String(i).padStart(3, '0')}`, tiebreaker: 1, bowl_picks: [] }))
    const admin = recordingAdmin({ pool: lockedPool, games: [], poolsRow, entries: many })
    const res = await loadBoard(admin as never, 'slug', NOW_LOCKED)
    expect(res?.state === 'locked' && res.board.entries.length).toBe(450)
    // 200 a page: 200, 200, then 50.
    expect(admin.reads.filter(t => t === 'bowl_entries')).toHaveLength(3)
  })

  const live = () => game({ id: 'g1', status: 'in_progress', home_score: 0, away_score: 0, kickoff_at: '2026-12-13T11:30:00Z' })

  const count = (reads: string[], table: string) => reads.filter(t => t === table).length

  it('syncs first when a game is in play and the last sync is over 30 seconds old, then serves the fresh rows', async () => {
    const opts = {
      pool: { ...lockedPool, last_synced_at: '2026-12-13T11:00:00Z' },
      games: [live()],
      poolsRow,
      entries,
    }
    const admin = recordingAdmin(opts)
    // The sync replaces the stored rows with new objects (never edits the old ones), so only a
    // fresh read by loadBoard can see them.
    sync.mockImplementation(async () => {
      opts.games = [{ ...opts.games[0], home_score: 14, away_score: 3 }]
      opts.pool = { ...opts.pool, last_synced_at: '2026-12-13T11:59:59Z' }
      return true
    })
    const res = await loadBoard(admin as never, 'slug', NOW_LOCKED)
    expect(sync).toHaveBeenCalledWith(expect.anything(), 'p1', { claimTtlMs: 25_000 })
    expect(refresh).not.toHaveBeenCalled()
    if (res?.state !== 'locked') throw new Error('expected locked')
    expect(res.board.games[0]).toMatchObject({ homeScore: 14, awayScore: 3 })
    expect(res.board.syncedAt).toBe('2026-12-13T11:59:59Z')
    // Read once before the sync and once after it.
    expect(count(admin.reads, 'bowl_pools')).toBe(2)
    expect(count(admin.reads, 'bowl_games')).toBe(2)
  })

  it('serves the stored rows when that sync fails', async () => {
    const admin = recordingAdmin({ pool: { ...lockedPool, last_synced_at: '2026-12-13T11:00:00Z' }, games: [live()], poolsRow, entries })
    sync.mockRejectedValue(new Error('espn down'))
    const res = await loadBoard(admin as never, 'slug', NOW_LOCKED)
    if (res?.state !== 'locked') throw new Error('expected locked')
    expect(res.board.games[0]).toMatchObject({ homeScore: 0, awayScore: 0 })
    expect(errSpy).toHaveBeenCalledWith('[bowl/board] live sync failed:', 'espn down')

    sync.mockResolvedValue(false) // skipped: another request holds the claim
    const before = { pools: count(admin.reads, 'bowl_pools'), games: count(admin.reads, 'bowl_games') }
    const again = await loadBoard(admin as never, 'slug', NOW_LOCKED)
    expect(again?.state).toBe('locked')
    // A sync that did not run (false) leaves the stored rows alone: one read of each, no re-read.
    expect(count(admin.reads, 'bowl_pools') - before.pools).toBe(1)
    expect(count(admin.reads, 'bowl_games') - before.games).toBe(1)
  })

  it('returns the locked board for a completed pool without syncing or queueing a refresh', async () => {
    const admin = recordingAdmin({ pool: { ...lockedPool, last_synced_at: '2026-12-13T11:00:00Z' }, games: [live()], poolsRow: { ...poolsRow, status: 'completed' }, entries })
    const res = await loadBoard(admin as never, 'slug', NOW_LOCKED)
    expect(res?.state).toBe('locked')
    expect(sync).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('does not wait on ESPN when nothing is in play', async () => {
    const admin = recordingAdmin({ pool: lockedPool, games: [game({ id: 'g1', status: 'final', home_score: 3, away_score: 1 })], poolsRow, entries })
    const res = await loadBoard(admin as never, 'slug', NOW_LOCKED)
    expect(res?.state).toBe('locked')
    expect(sync).not.toHaveBeenCalled()
    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }))
  })

  describe("a locked pool's entries, held 5 minutes", () => {
    const finalGame = (homeScore: number) => game({ id: 'g1', status: 'final', home_score: homeScore, away_score: 1 })
    const at = (ms: number) => new Date(NOW_LOCKED.getTime() + ms)
    const names = (res: BoardLoad | null) => (res?.state === 'locked' ? res.board.entries.map(e => e.name) : null)

    it('reads them once within 5 minutes, while the pool row and the scores are read every time', async () => {
      expect(BOARD_ENTRIES_TTL_MS).toBe(300_000)
      const opts = { pool: lockedPool, games: [finalGame(3)], poolsRow, entries }
      const admin = recordingAdmin(opts)
      await loadBoard(admin as never, 'slug', NOW_LOCKED)
      opts.games = [finalGame(9)]
      const again = await loadBoard(admin as never, 'slug', at(BOARD_ENTRIES_TTL_MS - 1))
      expect(count(admin.reads, 'bowl_entries')).toBe(1)
      expect(count(admin.reads, 'bowl_games')).toBe(2)
      expect(count(admin.reads, 'bowl_pools')).toBe(2)
      if (again?.state !== 'locked') throw new Error('expected locked')
      expect(again.board.games[0].homeScore).toBe(9)
      expect(names(again)).toEqual(['One', 'Two (turned off)'])
      expect(again.board.entries[0].picks).toEqual({ g1: 'a' })
    })

    it('reads them again once 5 minutes have passed', async () => {
      const admin = recordingAdmin({ pool: lockedPool, games: [finalGame(3)], poolsRow, entries })
      await loadBoard(admin as never, 'slug', NOW_LOCKED)
      await loadBoard(admin as never, 'slug', at(BOARD_ENTRIES_TTL_MS))
      expect(count(admin.reads, 'bowl_entries')).toBe(2)
    })

    it('holds nothing before the lock: a not_locked load neither reads nor fills, and the first locked load reads', async () => {
      const admin = recordingAdmin({ pool: lockedPool, games: [finalGame(3)], poolsRow, entries })
      expect((await loadBoard(admin as never, 'slug', new Date('2026-12-01T00:00:00Z')))?.state).toBe('not_locked')
      expect(count(admin.reads, 'bowl_entries')).toBe(0)
      expect(names(await loadBoard(admin as never, 'slug', NOW_LOCKED))).toEqual(['One', 'Two (turned off)'])
      expect(count(admin.reads, 'bowl_entries')).toBe(1)
    })

    it('asks the lock gate first on every call, even with entries held', async () => {
      const opts = { pool: lockedPool, games: [finalGame(3)], poolsRow, entries }
      const admin = recordingAdmin(opts)
      expect((await loadBoard(admin as never, 'slug', NOW_LOCKED))?.state).toBe('locked')
      opts.pool = { ...lockedPool, lock_at: '2026-12-20T17:00:00.000Z' } // no longer locked at NOW_LOCKED
      expect(await loadBoard(admin as never, 'slug', NOW_LOCKED)).toEqual({ state: 'not_locked', entryState: 'open' })
    })

    it("keeps each pool's entries apart", async () => {
      const a = recordingAdmin({ pool: lockedPool, games: [finalGame(3)], poolsRow, entries })
      const b = recordingAdmin({ pool: { ...lockedPool, id: 'p2' }, games: [finalGame(3)], poolsRow, entries: [{ id: 'e9', entry_name: 'Other Pool', tiebreaker: 1, bowl_picks: [] }] })
      expect(names(await loadBoard(a as never, 'slug', NOW_LOCKED))).toEqual(['One', 'Two (turned off)'])
      expect(names(await loadBoard(b as never, 'slug', NOW_LOCKED))).toEqual(['Other Pool'])
      expect(count(b.reads, 'bowl_entries')).toBe(1)
    })

    it('holds nothing after a failed read', async () => {
      const failing = recordingAdmin({ pool: lockedPool, games: [finalGame(3)], poolsRow, entriesError: { message: 'statement timeout' } })
      await expect(loadBoard(failing as never, 'slug', NOW_LOCKED)).rejects.toThrow('statement timeout')
      const admin = recordingAdmin({ pool: lockedPool, games: [finalGame(3)], poolsRow, entries })
      expect(names(await loadBoard(admin as never, 'slug', NOW_LOCKED))).toEqual(['One', 'Two (turned off)'])
      expect(count(admin.reads, 'bowl_entries')).toBe(1)
    })
  })
})


describe('entryStandings', () => {
  const games = [
    game({ id: 'g1', status: 'final', home_score: 30, away_score: 20 }),
    game({ id: 'g2', status: 'final', home_score: 10, away_score: 17 }),
  ]
  const board = assembleBoard({
    pool: lockedPool, poolName: 'Office Pool', games,
    entries: [
      entry('e1', 'Alpha', [['g1', 'a'], ['g2', 'b']]),
      entry('e2', 'Beta', [['g1', 'b'], ['g2', 'a']]),
      entry('e3', 'Gamma', [['g1', 'a'], ['g2', 'a']]),
    ],
  })

  it('gives each asked-for entry its place, points and the field size', () => {
    const got = entryStandings(board, ['e1', 'e2', 'e3'])
    const all = standings(board.games, board.entries)
    for (const s of all) expect(got[s.entryId]).toEqual({ rank: s.rank, total: s.total, of: 3, won: false })
    expect(got.e1).toEqual({ rank: 1, total: 17, of: 3, won: false })
    expect(got.e2.total).toBe(-17)
  })

  it('entryStandings marks the winner as won only once the pool is over', () => {
    const title = (status: 'final' | 'in_progress') => game({ id: 'title', round: 'final', bracket_slot: 'F', status, home_score: 30, away_score: 20 })
    const make = (status: 'final' | 'in_progress') => assembleBoard({
      pool: lockedPool, poolName: 'Office Pool', games: [...games, title(status)],
      entries: [
        entry('e1', 'Alpha', [['g1', 'a'], ['g2', 'b'], ['title', 'a']]),
        entry('e2', 'Beta', [['g1', 'b'], ['g2', 'a'], ['title', 'b']]),
      ],
    })
    const over = entryStandings(make('final'), ['e1', 'e2'])
    expect(over.e1.won).toBe(true)
    expect(over.e2.won).toBe(false)
    const notOver = entryStandings(make('in_progress'), ['e1', 'e2'])
    expect(notOver.e1.won).toBe(false)
    expect(notOver.e2.won).toBe(false)
  })

  it('leaves out an id that is not on the board', () => {
    const got = entryStandings(board, ['e1', 'someone-else'])
    expect(Object.keys(got)).toEqual(['e1'])
  })
})

describe('isBowlPoolOver', () => {
  /** Answers the games read with only the columns it asks for, so a column the check needs and forgets comes back missing. */
  function gamesDb(rows: BowlGameRow[], error: { message: string } | null = null) {
    return {
      from: () => {
        let cols: string[] = []
        const b = {
          select(c: string) { cols = c.split(',').map(s => s.trim()); return b },
          eq() { return b },
          then(resolve: (v: unknown) => unknown) {
            const data = rows.map(r => Object.fromEntries(cols.map(c => [c, (r as unknown as Record<string, unknown>)[c]])))
            return Promise.resolve(error ? { data: null, error } : { data, error: null }).then(resolve)
          },
        }
        return b
      },
    } as unknown as Admin
  }
  const bowl = (over: Partial<BowlGameRow> = {}) => game({ id: 'b1', status: 'final', home_score: 24, away_score: 17, ...over })
  const title = (over: Partial<BowlGameRow> = {}) =>
    game({ id: 'title', round: 'final', bracket_slot: 'F', name: 'National Championship', status: 'final', home_score: 28, away_score: 20, ...over })
  const over = (rows: BowlGameRow[], error: { message: string } | null = null) => isBowlPoolOver(gamesDb(rows, error), 'p1')

  it('is true once every counted game is final with a result, the championship among them', async () => {
    expect(await over([bowl(), title()])).toBe(true)
  })

  it('ignores a dropped bowl that never played', async () => {
    expect(await over([bowl(), bowl({ id: 'b2', included: false, status: 'scheduled', home_score: null, away_score: null }), title()])).toBe(true)
  })

  it('is false when the games cannot be read', async () => {
    expect(await over([bowl(), title()], { message: 'statement timeout' })).toBe(false)
  })

  it('is false with no championship row', async () => {
    expect(await over([bowl()])).toBe(false)
  })

  it('is false for a final championship with no result: a team missing or a score missing', async () => {
    expect(await over([bowl(), title({ away_team: null })])).toBe(false)
    expect(await over([bowl(), title({ home_score: null })])).toBe(false)
  })
})
