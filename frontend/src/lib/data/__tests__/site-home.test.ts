import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSiteHome } from '../site-home'

type Row = Record<string, unknown>
let rows: Record<string, Row[]>
let broken: string[]
let asked: Array<{ table: string; columns: string }>

/** Stands in for the service-role client: eq, in and is are applied to the columns a row has. */
const client = () => ({
  from(table: string) {
    let found = rows[table] ?? []
    const b: Record<string, unknown> = {}
    const same = () => b
    Object.assign(b, {
      select: (columns: string) => { asked.push({ table, columns }); return b },
      order: same, limit: same, range: same, not: same,
      eq: (c: string, v: unknown) => { found = found.filter((r) => !(c in r) || r[c] === v); return b },
      in: (c: string, v: unknown[]) => { found = found.filter((r) => !(c in r) || v.includes(r[c])); return b },
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve(broken.includes(table) ? { data: null, error: { message: 'down' } } : { data: found, error: null }).then(resolve, reject),
    })
    const one = () => Promise.resolve(broken.includes(table) ? { data: null, error: { message: 'down' } } : { data: found[0] ?? null, error: null })
    Object.assign(b, { maybeSingle: one, single: one })
    return b
  },
})
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => client() }))

const NOW = new Date('2026-12-17T18:00:00Z')
const pool = (id: string, name: string, type: string, org_id: string, over: Row = {}) => ({ id, name, type, org_id, status: 'open', archived_at: null, ...over })

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  broken = []
  asked = []
  rows = {
    organizations: [{ id: 'o2', name: 'TestOrg' }, { id: 'o1', name: 'Drewsbracket' }],
    org_memberships: [{ org_id: 'o1', user_id: 'drew', role: 'admin' }, { org_id: 'o1', user_id: 'me', role: 'admin' }, { org_id: 'o1', user_id: 'pat', role: 'member' }],
    profiles: [{ id: 'me', display_name: 'Brandon' }, { id: 'drew', display_name: 'Drew' }, { id: 'pat', display_name: 'Pat' }],
    pools: [
      pool('s', 'CFP Squares', 'squares', 'o1'), pool('b', 'Bowl Buster', 'bowl_buster', 'o1'), pool('n', 'Desperation', 'nfl_desperation', 'o1'),
      pool('old', 'SB Squares', 'squares', 'o1', { status: 'completed', archived_at: '2026-03-01T00:00:00Z' }),
    ],
    pool_memberships: [
      { pool_id: 's', user_id: 'me', role: 'commissioner', status: 'approved' },
      { pool_id: 's', user_id: 'pat', role: 'commissioner', status: 'approved' },
    ],
    sq_pools: [{ id: 'sq', pool_id: 's', public_slug: 'cfp', numbers_locked: false, grid_size: 10, mode: 'playoff', event_type: 'custom', scores_synced_at: '2026-12-17T17:00:00Z' }],
    sq_games: [{ sq_pool_id: 'sq', game_name: 'First Round', away_team: 'Indiana', home_team: 'BYU', status: 'scheduled', game_time: '2026-12-19T01:00:00Z', included: true }],
    sq_squares: Array.from({ length: 71 }, (_, i) => ({ sq_pool_id: 'sq', participant_name: `P${i}`, verified: true })),
    bowl_pools: [{ id: 'bp', pool_id: 'b', public_slug: 'bowls26', entries_open: true, lock_at: '2026-12-16T02:00:00Z', last_synced_at: '2026-12-17T17:24:00Z', last_sync_error: null }],
    bowl_games: [
      { id: 'g1', bowl_pool_id: 'bp', name: 'Boca Raton Bowl', round: 'bowl', kickoff_at: '2026-12-18T16:00:00Z', kickoff_tbd: false, status: 'scheduled', included: true, voided: false, pending_change: null, reopened_at: null },
      { id: 'g2', bowl_pool_id: 'bp', name: 'Cure Bowl', round: 'bowl', kickoff_at: '2026-12-16T02:00:00Z', kickoff_tbd: false, status: 'final', included: true, home_team: { id: 'h' }, away_team: { id: 'a' }, home_score: 20, away_score: 10, voided: false, pending_change: null, reopened_at: null },
    ],
    bowl_entrants: [{ id: 'e1', bowl_pool_id: 'bp', name: 'Sam', email: 'sam@example.com', active: true, confirmation_sent_at: '2026-12-10T00:00:00Z', confirmation_error: null, created_at: '2026-12-10T00:00:00Z' }],
    bowl_entries: [{ id: 'n1', bowl_pool_id: 'bp', entrant_id: 'e1', entry_name: 'Sam 1', submitted_at: '2026-12-10T00:00:00Z', verified: false }],
    nd_pools: [{ id: 'np', pool_id: 'n', public_slug: 'curlee', season_year: 2026 }],
    nd_weeks: [
      { season_year: 2026, week_number: 1, first_kickoff_at: '2026-09-10T00:00:00Z', last_kickoff_at: '2026-09-15T00:00:00Z', lock_at: '2026-09-13T17:00:00Z', status: 'final', finalized_at: '2026-09-15T05:00:00Z' },
      { season_year: 2026, week_number: 15, first_kickoff_at: '2026-12-18T01:15:00Z', last_kickoff_at: '2026-12-22T01:15:00Z', lock_at: '2026-12-20T18:00:00Z', status: 'open', finalized_at: null },
    ],
    nd_games: [{ season_year: 2026, last_synced_at: '2026-12-17T17:17:00Z' }],
    nd_entries: [{ nd_pool_id: 'np', active: true, invite_sent_at: '2026-09-01T00:00:00Z', last_seen_at: '2026-09-02T00:00:00Z' }],
  }
})

const load = () => getSiteHome('me', NOW)
const onlyPool = async (id: string) => (await load()).orgs.flatMap((o) => o.pools).find((p) => p.id === id)!

describe('getSiteHome', () => {
  it('brings the latest changes, and the rest of the page when they cannot be read', async () => {
    rows.audit_log = [{
      id: 'h1', created_at: '2026-12-17T14:14:00Z', actor_user_id: 'drew', actor_name: 'Drew', action: 'update', entity_table: 'sq_pools',
      org_id: 'o1', org_name: 'Drewsbracket', pool_id: 's', pool_name: 'CFP Squares', before: [{ numbers_locked: false }], after: [{ numbers_locked: true }], row_count: 1,
    }]
    expect((await load()).changes?.map((c) => [c.who, c.text, c.poolId])).toEqual([['Drew', 'locked the numbers', 's']])
    broken = ['audit_log']
    const home = await load()
    expect(home.changes).toBeNull()
    expect(home.orgs).toHaveLength(2)
  })

  it('puts what needs the admin from every pool in one list', async () => {
    expect((await load()).needs.map((n) => [n.poolName, n.text, n.urgent])).toEqual([
      ['CFP Squares', 'The numbers are not locked. First game:', true],
      ['CFP Squares', '29 squares are still open.', false],
      ['Bowl Buster', '1 entry is not verified.', false],
    ])
  })

  it('lists what is coming up across pools, soonest first', async () => {
    expect((await load()).moments.map((m) => m.text)).toEqual(['Week 15 starts', 'Boca Raton Bowl', 'First game: Indiana at BYU', 'Week 15 picks lock'])
  })

  it('groups pools by organization, with one line of figures, the public page and who runs each', async () => {
    const { orgs } = await load()
    expect(orgs.map((o) => [o.name, o.admins, o.pools.map((p) => p.name), o.archived])).toEqual([
      ['Drewsbracket', ['you', 'Drew'], ['CFP Squares', 'Bowl Buster', 'Desperation'], [{ id: 'old', name: 'SB Squares' }]],
      ['TestOrg', [], [], []],
    ])
    expect(orgs[0].pools).toMatchObject([
      { step: 'accepting', figures: '71 of 100 squares filled', publicPath: '/view/cfp', runBy: ['you', 'Drew', 'Pat'], next: { text: 'First game: Indiana at BYU' } },
      { step: 'playing', figures: '1 entry, 1 of 2 games final', publicPath: '/bowls/bowls26', runBy: ['you', 'Drew'], next: { text: 'Boca Raton Bowl' } },
      { step: 'playing', figures: '1 player', publicPath: '/desperation/curlee', next: { text: 'Week 15 starts' } },
    ])
  })

  it('counts a 5×5 grid to 25', async () => {
    rows.sq_pools[0].grid_size = 5
    rows.sq_squares = rows.sq_squares.slice(0, 24)
    expect((await onlyPool('s')).figures).toBe('24 of 25 squares filled')
    expect((await load()).needs.map((n) => n.text)).toContain('1 square is still open.')
  })

  it('says so when the last ESPN check failed, for Squares and Desperation too; a finished week is past caring', async () => {
    const failed = async () => (await load()).scores.filter((c) => c.problem).map((c) => c.poolId)
    expect(await failed()).toEqual([])
    rows.sq_pools[0].scores_failed_at = '2026-12-17T17:00:00Z'
    rows.nd_weeks[1].sync_failed_at = '2026-12-17T17:30:00Z'
    expect(await failed()).toEqual(['s', 'n'])
    // Every game over (the last score typed in by hand): there is nothing left to check
    const before = rows.sq_games
    rows.sq_games = before.map((g) => ({ ...g, status: 'final' }))
    expect(await failed()).toEqual(['n'])
    rows.sq_games = before
    rows.sq_pools[0].scores_failed_at = null
    rows.nd_weeks[1].sync_failed_at = null
    rows.nd_weeks[0].sync_failed_at = '2026-09-14T17:30:00Z'
    expect(await failed()).toEqual([])
  })

  it('says when each pool was last checked with ESPN, and which one failed', async () => {
    rows.bowl_pools[0].last_sync_error = 'ESPN answered 500'
    expect((await load()).scores).toEqual([
      { poolId: 's', poolName: 'CFP Squares', at: '2026-12-17T17:00:00Z', problem: false },
      { poolId: 'b', poolName: 'Bowl Buster', at: '2026-12-17T17:24:00Z', problem: true },
      { poolId: 'n', poolName: 'Desperation', at: '2026-12-17T17:17:00Z', problem: false },
    ])
  })

  it('counts emails that did not go out, in both kinds of pool that send them', async () => {
    expect((await load()).unsentEmails).toBe(0)
    rows.bowl_entrants[0].confirmation_error = 'bounced'
    rows.bowl_entrants[0].confirmation_sent_at = null
    rows.nd_entries.push({ nd_pool_id: 'np', active: true, invite_sent_at: null, last_seen_at: null })
    expect((await load()).unsentEmails).toBe(2)
  })

  it('a finished pool asks for nothing and is not checked with ESPN any more', async () => {
    rows.pools = [pool('s', 'CFP Squares', 'squares', 'o1', { status: 'completed' })]
    const home = await load()
    expect([home.needs, home.moments, home.scores]).toEqual([[], [], []])
    expect(home.orgs[0].pools[0]).toMatchObject({ step: 'finished' })
  })

  it('one pool that cannot be read says so, and the others still show', async () => {
    broken = ['bowl_entrants']
    const home = await load()
    expect((await onlyPool('b')).figures).toBeNull()
    expect(home.needs.map((n) => [n.poolName, n.text])).toContainEqual(['Bowl Buster', 'This pool could not be read just now.'])
    expect(home.moments.some((m) => m.poolId === 'n')).toBe(true)
  })

  it('throws when the list of pools itself cannot be read, rather than showing none', async () => {
    broken = ['pools']
    await expect(load()).rejects.toThrow(/pools/)
  })

  it('never asks for a private link or a pick, and returns no email address', async () => {
    const home = JSON.stringify(await load())
    expect(asked.map((a) => a.table)).not.toContain('nd_picks')
    expect(asked.map((a) => a.columns).join(' ')).not.toMatch(/access_token/)
    expect(home).not.toMatch(/@example\.com/)
  })

  it('blind draw: shows who waits to join', async () => {
    rows.pools = [pool('m', 'Blind Draw', 'march_madness', 'o1')]
    rows.mm_pools = [{ id: 'mm', pool_id: 'm', public_slug: 'draw', draw_completed: false }]
    rows.mm_entries = [{ id: 'x', mm_pool_id: 'mm' }]
    rows.pool_memberships = [{ pool_id: 'm', user_id: 'pat', role: 'member', status: 'pending' }]
    const home = await load()
    expect(home.needs).toMatchObject([{ text: '1 person asked to join.', href: '/pools/m/members' }])
    expect(home.orgs[0].pools[0]).toMatchObject({ step: 'accepting', figures: '1 entry' })
  })
})
