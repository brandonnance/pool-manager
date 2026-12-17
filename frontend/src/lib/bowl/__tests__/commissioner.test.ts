import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createClient } from '@/lib/supabase/server'
import { loadBoard, type Board } from '@/lib/bowl/board'
import { requireBowlCommissioner, type Admin } from '../server'
import { countedScoreGames, type BowlGameRow } from '../sync'
import { pool } from './helpers'

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/bowl/board', () => ({ loadBoard: vi.fn() }))

type Row = Record<string, unknown>

/** A read-only fake: a query returns the table's rows that match every `eq` filter. It has no write methods. */
function fakeDb(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const filters: Array<[string, unknown]> = []
      const rows = () => (tables[table] ?? []).filter(r => filters.every(([k, v]) => r[k] === v))
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => { filters.push([k, v]); return b },
        single: async () => {
          const r = rows()
          return r.length === 1 ? { data: r[0], error: null } : { data: null, error: { message: 'no single row' } }
        },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      }
      return b
    },
  }
}

const admin = fakeDb({
  bowl_pools: [pool({ id: 'bp-1', pool_id: 'pool-1' }), pool({ id: 'bp-2', pool_id: 'pool-2', public_slug: 'other' })],
  pools: [
    { id: 'pool-1', org_id: 'org-1', name: 'Office Bowls', status: 'open' },
    { id: 'pool-2', org_id: 'org-2', name: 'Other Bowls', status: 'open' },
  ],
}) as unknown as Admin

const ME = 'user-1'

/** The session the check reads the viewer's roles through (RLS applies there in real life). */
function signIn(userId: string | null, rows: { profile?: Row; org?: Row[]; pool?: Row[] } = {}) {
  vi.mocked(createClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    ...fakeDb({
      profiles: [{ id: ME, is_super_admin: false, ...rows.profile }],
      org_memberships: (rows.org ?? []).map(r => ({ user_id: ME, ...r })),
      pool_memberships: (rows.pool ?? []).map(r => ({ user_id: ME, ...r })),
    }),
  } as never)
}

const check = () => requireBowlCommissioner(admin, 'bp-1')
const refused = (status: number) => expect.objectContaining({ ok: false, status })

describe('requireBowlCommissioner', () => {
  it('401 when signed out', async () => {
    signIn(null)
    expect(await check()).toEqual({ ok: false, status: 401, error: 'Unauthorized' })
  })

  it('404 for an unknown bowl pool', async () => {
    signIn(ME, { pool: [{ pool_id: 'pool-1', role: 'commissioner', status: 'approved' }] })
    expect(await requireBowlCommissioner(admin, 'no-such-pool')).toEqual({ ok: false, status: 404, error: 'Pool not found' })
  })

  it('403 for a signed-in person with no role here', async () => {
    signIn(ME)
    expect(await check()).toEqual({ ok: false, status: 403, error: 'Commissioner access required' })
  })

  it('403 for an approved member who is not a commissioner', async () => {
    signIn(ME, { org: [{ org_id: 'org-1', role: 'member' }], pool: [{ pool_id: 'pool-1', role: 'member', status: 'approved' }] })
    expect(await check()).toEqual(refused(403))
  })

  it('403 for a commissioner whose membership is still pending', async () => {
    signIn(ME, { pool: [{ pool_id: 'pool-1', role: 'commissioner', status: 'pending' }] })
    expect(await check()).toEqual(refused(403))
  })

  it('403 for a commissioner of a different pool', async () => {
    signIn(ME, { pool: [{ pool_id: 'pool-2', role: 'commissioner', status: 'approved' }] })
    expect(await check()).toEqual(refused(403))
    expect(await requireBowlCommissioner(admin, 'bp-2')).toMatchObject({ ok: true }) // their own pool
  })

  it('403 for an admin of a different org', async () => {
    signIn(ME, { org: [{ org_id: 'org-2', role: 'admin' }] })
    expect(await check()).toEqual(refused(403))
  })

  it('allows an approved commissioner of this pool', async () => {
    signIn(ME, { pool: [{ pool_id: 'pool-1', role: 'commissioner', status: 'approved' }] })
    expect(await check()).toEqual({
      ok: true, userId: ME, bowlPool: expect.objectContaining({ id: 'bp-1' }),
      pool: { id: 'pool-1', org_id: 'org-1', name: 'Office Bowls', status: 'open' },
    })
  })

  it('allows an admin of the pool\'s org, with no pool membership', async () => {
    signIn(ME, { org: [{ org_id: 'org-1', role: 'admin' }] })
    expect(await check()).toMatchObject({ ok: true, userId: ME })
  })

  it('allows a super admin with no membership at all', async () => {
    signIn(ME, { profile: { is_super_admin: true } })
    expect(await check()).toMatchObject({ ok: true, userId: ME })
  })
})

describe('getBowlData entrants', () => {
  it('returns each person\'s entries oldest first, each with its verified mark', async () => {
    const { createAdminClient } = await import('@/lib/supabase/admin')
    const { getBowlData } = await import('@/lib/data/bowl')
    const rows: Record<string, unknown> = {
      bowl_pools: { id: 'bp-1' },
      pools: { status: 'open' },
      bowl_games: [],
      bowl_entrants: [
        { id: 'en-1', name: 'Pat', email: 'pat@example.com', active: true, confirmation_sent_at: null, confirmation_error: null, created_at: 'x' },
        { id: 'en-2', name: 'Sam', email: 'sam@example.com', active: false, confirmation_sent_at: null, confirmation_error: null, created_at: 'y' },
      ],
      bowl_entries: [
        { id: 'e3', entrant_id: 'en-1', entry_name: 'Third', submitted_at: '2026-12-03T00:00:00Z', verified: false },
        { id: 'e1', entrant_id: 'en-1', entry_name: 'First', submitted_at: '2026-12-01T00:00:00Z', verified: true },
        { id: 'e2', entrant_id: 'en-1', entry_name: 'Second', submitted_at: '2026-12-02T00:00:00Z', verified: true },
        { id: 'e4', entrant_id: 'en-2', entry_name: 'Sam One', submitted_at: '2026-12-02T00:00:00Z', verified: false },
      ],
    }
    vi.mocked(createAdminClient).mockReturnValue({
      from: (table: string) => {
        const b: Record<string, unknown> = {
          select: () => b, eq: () => b, order: () => b,
          single: async () => ({ data: rows[table], error: null }),
          maybeSingle: async () => ({ data: rows[table], error: null }),
          then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows[table], error: null }).then(resolve),
        }
        return b
      },
    } as never)
    const data = await getBowlData('pool-1')
    expect(data!.entryCount).toBe(4)
    expect(data!.entrants[0].entries).toEqual([
      { id: 'e1', entryName: 'First', verified: true }, { id: 'e2', entryName: 'Second', verified: true }, { id: 'e3', entryName: 'Third', verified: false },
    ])
    expect(data!.entrants[0].entryCount).toBe(3)
    expect(data!.entrants[1].entries).toEqual([{ id: 'e4', entryName: 'Sam One', verified: false }])
  })
})

describe('getBowlData: who owes a pick', () => {
  const team = (id: string, name: string) => ({ id, abbr: id, name, rank: null, logo: null })
  const reopened = { id: 'g1', bowl_pool_id: 'bp-1', round: 'bowl', name: 'Pop-Tarts Bowl', included: true, voided: false, reopened_at: '2026-12-08T12:00:00Z', away_team: team('10', 'Iowa State'), home_team: team('20', 'Miami') }
  const person = (id: string, over: Row = {}) => ({
    id, name: id, email: `${id}@example.com`, active: true, confirmation_sent_at: '2026-12-01T00:00:00Z', confirmation_error: null,
    repick_notice_sent_at: null, repick_notice_error: null, created_at: 'x', ...over,
  })
  const entry = (id: string, entrant: string) => ({ id, entrant_id: entrant, entry_name: id, submitted_at: '2026-12-01T00:00:00Z' })

  async function load(games: Row[], extra: { entrants?: Row[] } = {}) {
    const { createAdminClient } = await import('@/lib/supabase/admin')
    const { getBowlData } = await import('@/lib/data/bowl')
    const rows: Record<string, unknown> = {
      bowl_pools: { id: 'bp-1' }, pools: { status: 'open' }, bowl_games: games,
      bowl_entrants: extra.entrants ?? [person('en-1'), person('en-2'), person('en-3')],
      bowl_entries: [entry('e1', 'en-1'), entry('e2', 'en-2'), entry('e3', 'en-3')],
      bowl_picks: [{ entry_id: 'e1', game_id: 'g1', team_id: '10' }, { entry_id: 'e2', game_id: 'g1', team_id: '99' }],
    }
    const pickQueries: Array<{ in: Array<[string, unknown]> }> = []
    vi.mocked(createAdminClient).mockReturnValue({
      from: (table: string) => {
        const q = { in: [] as Array<[string, unknown]> }
        if (table === 'bowl_picks') pickQueries.push(q)
        const b: Record<string, unknown> = {
          select: () => b, eq: () => b, order: () => b,
          in: (col: string, v: unknown) => { q.in.push([col, v]); return b },
          range: () => b,
          single: async () => ({ data: rows[table], error: null }),
          maybeSingle: async () => ({ data: rows[table], error: null }),
          then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows[table], error: null }).then(resolve),
        }
        return b
      },
    } as never)
    return { data: (await getBowlData('pool-1'))!, pickQueries }
  }

  it('asks for the picks of the reopened games only, and counts who owes', async () => {
    const { data, pickQueries } = await load([reopened])
    expect(pickQueries).toHaveLength(1)
    expect(pickQueries[0].in).toEqual([['game_id', ['g1']]])
    expect(data.entrants.map(e => e.owes)).toEqual([0, 1, 1])
    expect(data.owed).toEqual({ people: 2, entries: 2, notEmailed: 2, skipped: 0 })
    expect(data.entrants[0]).toMatchObject({ repick_notice_sent_at: null, repick_notice_error: null })
  })

  it('with no reopened game it asks for no picks and nobody owes', async () => {
    const { data, pickQueries } = await load([{ ...reopened, reopened_at: null }])
    expect(pickQueries).toEqual([])
    expect(data.owed).toEqual({ people: 0, entries: 0, notEmailed: 0, skipped: 0 })
    expect(data.entrants.every(e => e.owes === 0)).toBe(true)
  })

  it('counts a disabled person\'s owed picks on their row but not in the people count, and a never-confirmed person as skipped', async () => {
    const { data } = await load([reopened], { entrants: [person('en-1'), person('en-2', { active: false }), person('en-3', { confirmation_sent_at: null })] })
    expect(data.entrants.map(e => e.owes)).toEqual([0, 1, 1])
    expect(data.owed).toEqual({ people: 1, entries: 1, notEmailed: 0, skipped: 1 })
  })
})

describe('getBowlData: the result and what is still open', () => {
  const team = (id: string) => ({ id, abbr: id.toUpperCase(), name: `Team ${id}`, rank: null, logo: null })
  const row = (over: Partial<BowlGameRow> & { id: string }): BowlGameRow => ({
    away_score: 17, away_team: team('b') as never, bowl_pool_id: 'bp-1', bracket_slot: null, clock: null,
    espn_event_id: `ev-${over.id}`, home_score: 24, home_team: team('a') as never, included: true,
    kickoff_at: '2026-12-20T17:00:00Z', kickoff_tbd: false, last_synced_at: null, name: 'Pop-Tarts Bowl',
    odds_details: null, odds_provider: null, pending_change: null, period: null, reopened_at: null,
    round: 'bowl', status: 'final', void_reason: null, voided: false, ...over,
  })
  const bowl = (over: Partial<BowlGameRow> = {}) => row({ id: 'b1', ...over })
  const title = (over: Partial<BowlGameRow> = {}) =>
    row({ id: 'f', round: 'final', bracket_slot: 'F', name: 'National Championship', kickoff_at: '2027-01-20T00:30:00Z', home_score: 28, away_score: 20, ...over })
  const unmatchedSemi = row({
    id: 'sfa', round: 'sf', bracket_slot: 'SFA', name: 'Semifinal', espn_event_id: null, kickoff_at: null,
    status: 'scheduled', home_team: null, away_team: null, home_score: null, away_score: null,
  })
  const EMAIL = 'pat.person@example.com'
  const TOKEN = '0123456789abcdef0123456789abcdef0123456789abcdef'

  let errSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    vi.mocked(loadBoard).mockReset()
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => errSpy.mockRestore())

  const PAST = '2020-12-12T17:00:00Z'
  async function load(games: BowlGameRow[], entries: Row[] = [{ id: 'e1', entrant_id: 'en-1', entry_name: 'Alpha', submitted_at: '2026-12-01T00:00:00Z' }], lockAt: string | null = PAST) {
    const { createAdminClient } = await import('@/lib/supabase/admin')
    const { getBowlData } = await import('@/lib/data/bowl')
    const rows: Record<string, unknown> = {
      bowl_pools: pool({ id: 'bp-1', public_slug: 'office', lock_at: lockAt }), pools: { status: 'open' }, bowl_games: games,
      bowl_entrants: [{ id: 'en-1', name: 'Pat', email: EMAIL, active: true, confirmation_sent_at: null, confirmation_error: null, created_at: 'x' }],
      bowl_entries: entries,
    }
    vi.mocked(createAdminClient).mockReturnValue({
      from: (table: string) => {
        const b: Record<string, unknown> = {
          select: () => b, eq: () => b, order: () => b,
          single: async () => ({ data: rows[table], error: null }),
          maybeSingle: async () => ({ data: rows[table], error: null }),
          then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows[table], error: null }).then(resolve),
        }
        return b
      },
    } as never)
    return (await getBowlData('pool-1'))!
  }
  /** The board loadBoard would serve for these games: Alpha picked the home team of every game. */
  const boardOf = (games: BowlGameRow[], entries = [{ id: 'e1', name: 'Alpha', tiebreaker: 40, picks: Object.fromEntries(games.map(g => [g.id, 'a'])) }]) =>
    ({ state: 'locked' as const, board: { games: countedScoreGames(games), entries } as unknown as Board })

  it('names the winner once the pool is over', async () => {
    const games = [bowl(), title()]
    vi.mocked(loadBoard).mockResolvedValue(boardOf(games))
    const data = await load(games)
    expect(data.finish).toEqual({ over: true, headline: 'Winner: Alpha · 15 points', detail: null, open: [] })
    expect(loadBoard).toHaveBeenCalledWith(expect.anything(), 'office')
  })

  it('still returns the page data when the board cannot be read: no winner line, a fixed log phrase with no email or token', async () => {
    vi.mocked(loadBoard).mockRejectedValue(new Error(`timeout reading ${EMAIL} ${TOKEN}`))
    const data = await load([bowl(), title()])
    expect(data.entryCount).toBe(1)
    expect(data.finish).toEqual({ over: true, headline: null, detail: null, open: [] })
    expect(errSpy).toHaveBeenCalledTimes(1)
    expect(errSpy).toHaveBeenCalledWith('[bowl/data] the board could not be read')
    const logged = JSON.stringify(errSpy.mock.calls)
    expect(logged).not.toContain(EMAIL)
    expect(logged).not.toContain(TOKEN)
  })

  it('has no winner line when the board answers not_locked', async () => {
    vi.mocked(loadBoard).mockResolvedValue({ state: 'not_locked', entryState: 'open' })
    const data = await load([bowl(), title()])
    expect(data.finish).toEqual({ over: true, headline: null, detail: null, open: [] })
    expect(errSpy).not.toHaveBeenCalled()
  })

  it('has no winner line when the pool is over with no entries', async () => {
    const games = [bowl(), title()]
    vi.mocked(loadBoard).mockResolvedValue(boardOf(games, []))
    const data = await load(games, [])
    expect(data.entryCount).toBe(0)
    expect(data.finish).toEqual({ over: true, headline: null, detail: null, open: [] })
  })

  it('names the counted games still open once the championship is final, a playoff row with no ESPN game by its place in the bracket', async () => {
    const dropped = bowl({ id: 'b3', name: 'Dropped Bowl', included: false, status: 'scheduled', home_score: null, away_score: null })
    const data = await load([bowl(), bowl({ id: 'b2', name: 'Postponed Bowl', status: 'scheduled', home_score: null, away_score: null }), dropped, unmatchedSemi, title()])
    expect(data.finish).toEqual({ over: false, headline: null, detail: null, open: ['Postponed Bowl', "Semifinal · 1 and 4 seeds' side"] })
  })

  it('names a final game with no result as open, the championship included, and fills the list for a voided championship too', async () => {
    const oneTeam = await load([bowl(), title({ away_team: null })])
    expect(oneTeam.finish.open).toEqual(['National Championship'])
    const voided = await load([bowl({ home_score: null }), title({ voided: true, status: 'scheduled' })])
    expect(voided.finish.open).toEqual(['Pop-Tarts Bowl'])
  })

  describe('the top five', () => {
    const upcoming = bowl({ id: 'b2', status: 'scheduled', home_score: null, away_score: null })
    const entries = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `e${i}`, name: `Entry ${i}`, tiebreaker: 40, picks: { b1: i < 2 ? 'a' : 'b' } as Record<string, string> }))

    it('gives the first five places once a game has a score, level entries sharing one', async () => {
      const games = [bowl(), upcoming]
      vi.mocked(loadBoard).mockResolvedValue(boardOf(games, entries(6)))
      const { top } = await load(games)
      expect(top).toEqual([
        { id: 'e0', name: 'Entry 0', place: 'T1', total: 7 }, { id: 'e1', name: 'Entry 1', place: 'T1', total: 7 },
        { id: 'e2', name: 'Entry 2', place: 'T3', total: -7 }, { id: 'e3', name: 'Entry 3', place: 'T3', total: -7 }, { id: 'e4', name: 'Entry 4', place: 'T3', total: -7 },
      ])
    })

    it('is empty until a game has a score, and reads no board before the lock', async () => {
      vi.mocked(loadBoard).mockResolvedValue(boardOf([upcoming], entries(3)))
      expect((await load([upcoming])).top).toEqual([])
      vi.mocked(loadBoard).mockClear()
      expect((await load([upcoming], undefined, '2099-01-01T00:00:00Z')).top).toEqual([])
      expect((await load([upcoming], undefined, null)).top).toEqual([])
      expect(loadBoard).not.toHaveBeenCalled()
    })

    it('is null when the board could not be read', async () => {
      vi.mocked(loadBoard).mockRejectedValue(new Error('timeout'))
      expect((await load([bowl(), upcoming])).top).toBeNull()
    })
  })

  it('lists nothing while the championship is still to be played', async () => {
    const data = await load([bowl({ status: 'scheduled', home_score: null, away_score: null }), title({ status: 'in_progress' })])
    expect(data.finish).toEqual({ over: false, headline: null, detail: null, open: [] })
  })
})
