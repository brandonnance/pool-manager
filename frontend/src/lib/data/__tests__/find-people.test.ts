import { beforeEach, describe, expect, it, vi } from 'vitest'
import { findAnyone } from '../find-people'

type Row = Record<string, unknown>
let rows: Record<string, Row[]>
let broken: string[]
let asked: string[]
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from(table: string) {
      let found = rows[table] ?? []
      const b: Record<string, unknown> = {}
      Object.assign(b, {
        select: (columns: string) => { asked.push(`${table}: ${columns}`); return b },
        order: () => b,
        eq: (c: string, v: unknown) => { found = found.filter((r) => r[c] === v); return b },
        not: (c: string) => { found = found.filter((r) => r[c] !== null); return b },
        range: (from: number, to: number) => Promise.resolve(broken.includes(table)
          ? { data: null, error: { message: 'down' }, count: null }
          : { data: found.slice(from, to + 1), error: null, count: found.length }),
      })
      return b
    },
  }),
}))

const named = (id: string, name: string, archived_at: string | null = null) => ({ pools: { id, name, archived_at } })
beforeEach(() => {
  broken = []
  asked = []
  rows = {
    bowl_entrants: [{ id: 'e1', name: 'Sam Smith', email: 'sam@example.com', active: true, confirmation_sent_at: '2026-12-10T00:00:00Z', confirmation_error: null, last_seen_at: '2026-12-14T00:00:00Z', bowl_pools: named('b', 'Bowl Buster'), bowl_entries: [{ entry_name: 'Thunder' }, { entry_name: 'Lightning' }] }],
    nd_entries: [{ id: 'n1', display_name: null, email: 'sam@example.com', active: true, invite_sent_at: null, last_seen_at: null, joined_week: 1, nd_pools: named('n', 'Desperation') }],
    sq_squares: [
      { id: 'q1', sq_pool_id: 'sq', participant_name: 'Samwise', verified: true, sq_pools: named('s', 'CFP Squares') },
      { id: 'q2', sq_pool_id: 'sq', participant_name: 'samwise', verified: false, sq_pools: named('s', 'CFP Squares') },
      { id: 'q3', sq_pool_id: 'old', participant_name: 'Samwise', verified: true, sq_pools: named('o', 'SB Squares', '2026-03-01T00:00:00Z') },
    ],
    mm_entries: [{ id: 'm1', display_name: 'Sam Smith', email: 'sam@example.com', mm_pools: named('m', 'Blind Draw', '2026-04-10T00:00:00Z') }],
    gp_entries: [{ id: 'g1', participant_name: 'Pat Jones', participant_email: 'pat@example.com', entry_name: 'Fore', pool_id: 'g', ...named('g', 'Farmers', '2026-02-10T00:00:00Z') }],
    profiles: [{ id: 'u1', display_name: 'Drew', email: 'drew@example.com', is_super_admin: false, deactivated_at: null }, { id: 'u2', display_name: 'BG', email: 'bg@example.com', is_super_admin: false, deactivated_at: '2026-09-06T00:00:00Z' }],
    org_memberships: [{ id: 'om', user_id: 'u1', role: 'admin', organizations: { id: 'o1', name: 'Drewsbracket' } }],
    pool_memberships: [{ id: 'pm', user_id: 'u1', role: 'commissioner', status: 'approved', ...named('s', 'CFP Squares') }],
  }
})
const places = async (q: string, i = 0) => (await findAnyone(q)).people[i].places.map((p) => [p.title, p.detail, p.href, p.problem])

describe('findAnyone', () => {
  it('gathers one person\'s pools by email, each with a link to the list filtered to them', async () => {
    const { people } = await findAnyone('sam smith')
    expect(people).toHaveLength(1)
    expect(await places('sam smith')).toEqual([
      ['Bowl Buster', '2 entries: Thunder, Lightning', '/pools/b?tab=entries&person=e1', null],
      ['Desperation', 'Player', '/pools/n?tab=entries&person=n1', 'Never emailed their link.'],
      ['Blind Draw', '1 entry', '/pools/m', null],
    ])
    expect(people[0].places[0]).toMatchObject({ openedAt: '2026-12-14T00:00:00Z', emailedAt: '2026-12-10T00:00:00Z', archived: false })
    expect(people[0].places[2].archived).toBe(true)
  })
  it('finds someone by what they called their entry', async () => {
    expect((await findAnyone('lightning')).people[0].name).toBe('Sam Smith')
    expect((await findAnyone('fore')).people[0].name).toBe('Pat Jones')
  })
  it('says what is wrong with a link', async () => {
    Object.assign(rows.bowl_entrants[0], { confirmation_sent_at: null, confirmation_error: 'bounced' })
    expect((await places('sam smith'))[0][3]).toBe('The email with their link did not go out.')
    Object.assign(rows.bowl_entrants[0], { active: false })
    Object.assign(rows.nd_entries[0], { active: false })
    expect((await places('sam smith')).map((p) => p[3])).toEqual(['Their link is turned off.', 'Their link is turned off.', null])
  })
  it('squares: one line per grid, counted, by name only', async () => {
    const { people } = await findAnyone('samwise')
    expect(people).toHaveLength(1)
    expect(people[0]).toMatchObject({ nameOnly: true, email: null })
    expect(await places('samwise')).toEqual([
      ['CFP Squares', '2 squares, 1 not verified', '/pools/s?tab=entries&person=q1', null],
      ['SB Squares', '1 square', '/pools/o?tab=entries&person=q3', null],
    ])
  })
  it('several entries in one blind draw or golf pool are one line', async () => {
    rows.mm_entries.push({ ...rows.mm_entries[0], id: 'm2' }, { ...rows.mm_entries[0], id: 'm3', email: null })
    rows.gp_entries.push({ ...rows.gp_entries[0], id: 'g2', entry_name: 'Birdie' })
    const { people } = await findAnyone('sam smith')
    expect(people.map((p) => p.places.filter((x) => x.title === 'Blind Draw').map((x) => x.detail))).toEqual([['2 entries'], ['1 entry']])
    expect((await places('pat jones')).map((p) => p[1])).toEqual(['2 entries: Fore, Birdie'])
    expect(await places('birdie')).toHaveLength(1)
  })
  it('an account: its roles and whether it is deactivated', async () => {
    expect(await places('drew')).toEqual([
      ['Account', 'Can sign in', '/admin/users', null],
      ['Drewsbracket', 'Organization admin', '/orgs/o1/members', null],
      ['CFP Squares', 'Runs this pool', '/pools/s?tab=settings', null],
    ])
    expect((await places('bg@'))[0]).toEqual(['Account', 'Deactivated', '/admin/users', null])
  })
  it('fails as a whole when one list cannot be read, so a short result never looks complete', async () => {
    broken = ['nd_entries']
    await expect(findAnyone('sam')).rejects.toThrow(/nd_entries/)
  })
  it('reads nothing for one letter, and never reads a link, a pick or a score', async () => {
    expect(await findAnyone('s')).toEqual({ people: [], more: 0 })
    expect(asked).toEqual([])
    await findAnyone('sam')
    expect(asked.join('\n')).not.toMatch(/token|picks|score|\*/)
  })
})
