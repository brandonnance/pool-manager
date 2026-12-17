import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getHistory, latestChanges } from '../history'

type Row = Record<string, unknown>
let rows: Record<string, Row[]>
let broken: string[]
let asked: Array<{ table: string; columns: string }>

/** Stands in for the service-role client: eq, order and range are applied. */
const client = () => ({
  from(table: string) {
    let found = [...(rows[table] ?? [])]
    const orders: Array<[string, boolean]> = []
    let window: [number, number] = [0, 999]
    const b: Record<string, unknown> = {}
    Object.assign(b, {
      select: (columns: string) => { asked.push({ table, columns }); return b },
      eq: (c: string, v: unknown) => { found = found.filter((r) => r[c] === v); return b },
      order: (c: string, o?: { ascending?: boolean }) => { orders.push([c, o?.ascending !== false]); return b },
      range: (from: number, to: number) => { window = [from, to]; return b },
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
        const sorted = found.sort((x, y) => {
          for (const [c, up] of orders) if (x[c] !== y[c]) return (String(x[c]) < String(y[c]) ? -1 : 1) * (up ? 1 : -1)
          return 0
        })
        return Promise.resolve(broken.includes(table) ? { data: null, error: { message: 'down' } } : { data: sorted.slice(window[0], window[1] + 1), error: null }).then(resolve, reject)
      },
    })
    return b
  },
})
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => client() }))

/** Entries opened and closed in turn: the same thing is never done twice in a row, so each row is one line. */
const change = (i: number, over: Row = {}): Row => ({
  id: `h${String(i).padStart(4, '0')}`, created_at: new Date(Date.parse('2026-12-17T12:00:00Z') + i * 60_000).toISOString(),
  actor_user_id: 'drew', actor_name: 'Drew', action: 'update', entity_table: 'bowl_pools', org_id: 'o1', org_name: 'Drewsbracket', pool_id: 'b', pool_name: 'Bowl Buster',
  before: [{ entries_open: i % 2 === 0 }], after: [{ entries_open: i % 2 === 1 }], row_count: 1, ...over,
})

beforeEach(() => {
  broken = []
  asked = []
  rows = {
    audit_log: [change(1), change(3, { pool_id: 'gone', pool_name: 'Old Pool' }), change(2, { actor_user_id: 'me', actor_name: 'Brandon' })],
    pools: [{ id: 'b', name: 'Bowl Buster' }, { id: 'a', name: 'A Pool' }],
    profiles: [{ id: 'me', display_name: 'Brandon', email: 'b@example.com' }, { id: 'drew', display_name: 'Drew', email: 'd@example.com' }, { id: 'x', display_name: null, email: 'sam@example.com' }],
  }
})

describe('getHistory', () => {
  it('gives the newest first, and links only to a pool that is still there', async () => {
    const { lines, more } = await getHistory({})
    expect(lines.map((l) => [l.who, l.text, l.place, l.poolId])).toEqual([
      ['Drew', 'opened entries', 'Old Pool', null], ['Brandon', 'closed entries', 'Bowl Buster', 'b'], ['Drew', 'opened entries', 'Bowl Buster', 'b'],
    ])
    expect(more).toBe(false)
  })

  it('narrows to one pool, one person, or both', async () => {
    expect((await getHistory({ poolId: 'b' })).lines).toHaveLength(2)
    expect((await getHistory({ personId: 'me' })).lines).toHaveLength(1)
    expect((await getHistory({ poolId: 'gone', personId: 'me' })).lines).toEqual([])
  })

  it('offers every pool to narrow by, a deleted one it has changes for too, and everyone with an account', async () => {
    const { pools, people } = await getHistory({})
    expect(pools).toEqual([{ id: 'a', name: 'A Pool' }, { id: 'b', name: 'Bowl Buster' }, { id: 'gone', name: 'Old Pool (deleted)' }])
    expect(people.map((p) => p.name)).toEqual(['Brandon', 'Drew', 'sam'])
  })

  it('reads a page at a time, with nothing skipped or shown twice between them', async () => {
    rows.audit_log = Array.from({ length: 150 }, (_, i) => change(i))
    const [first, second, third] = await Promise.all([getHistory({}), getHistory({ page: 2 }), getHistory({ page: 3 })])
    expect([first.more, second.more, third.more]).toEqual([true, false, false])
    expect(new Set([...first.lines, ...second.lines].map((l) => l.id)).size).toBe(150)
    expect(third.lines).toEqual([])
  })

  it('fails rather than showing an empty history when it cannot be read', async () => {
    broken = ['audit_log']
    await expect(getHistory({})).rejects.toThrow('The change history could not be read: down')
  })
})

describe('latestChanges', () => {
  it('gives the last eight lines, however many saves each took', async () => {
    const tick = (i: number) => change(100 + i, { entity_table: 'bowl_entries', before: [{ verified: false, entry_name: `E${i}` }], after: [{ verified: true, entry_name: `E${i}` }], created_at: new Date(Date.parse('2026-12-17T18:00:00Z') + i * 1000).toISOString() })
    rows.audit_log = [...Array.from({ length: 20 }, (_, i) => change(i)), ...Array.from({ length: 12 }, (_, i) => tick(i))]
    const lines = await latestChanges(client() as never, new Set(['b']))
    expect(lines).toHaveLength(8)
    expect(lines[0].text).toBe('marked 12 entries verified: E11, E10, E9 and 9 more')
  })

  it('carries no email address, before or after: the home page shows none', async () => {
    rows.audit_log = [change(1, { entity_table: 'nd_entries', action: 'insert', before: null, after: [{ email: 'new@example.com', display_name: null }] })]
    expect(JSON.stringify(await latestChanges(client() as never, new Set()))).not.toContain('@')
  })
})
