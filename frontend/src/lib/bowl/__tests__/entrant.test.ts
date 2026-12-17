import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  entrantEntries, getEntrantByToken, isEntrantToken,
  type Admin, type SavedEntryRow, type SavedPickRow,
} from '../server'
import { buildSheet, type Sheet } from '../entry-rules'
import { roundOf, type SlotPicks } from '../bracket'
import { PLAYOFF_ORDER } from '../sheet-view'
import { donePicks } from '../submit-view'
import type { BowlGameRow, BowlPoolRow } from '../sync'
import { pool25, rows2025 } from './helpers'

const NOW = new Date('2026-12-08T12:00:00.000Z') // before pool25's lock
const TOKEN = 'a'.repeat(48)
const OTHER_TOKEN = 'b'.repeat(48)
const DISABLED_TOKEN = 'c'.repeat(48)
const POOL_B_TOKEN = 'd'.repeat(48)

const poolA: BowlPoolRow = { ...pool25, id: 'bp-a', pool_id: 'pool-a', public_slug: 'pool-a', entries_open: true }
const poolB: BowlPoolRow = { ...pool25, id: 'bp-b', pool_id: 'pool-b', public_slug: 'pool-b', entries_open: true }
const gamesA: BowlGameRow[] = rows2025.map(g => ({ ...g, bowl_pool_id: poolA.id }))
const sheet: Sheet = buildSheet(poolA, 'Pool A', gamesA, 0)
const s = sheet.seeds

const bracketOne: SlotPicks = {
  R1A: s[8].id, R1B: s[7].id, R1C: s[6].id, R1D: s[5].id,
  QFA: s[1].id, QFB: s[2].id, QFC: s[3].id, QFD: s[4].id,
  SFA: s[1].id, SFB: s[2].id, F: s[1].id,
}
const bracketTwo: SlotPicks = {
  R1A: s[9].id, R1B: s[10].id, R1C: s[11].id, R1D: s[12].id,
  QFA: s[9].id, QFB: s[10].id, QFC: s[11].id, QFD: s[12].id,
  SFA: s[12].id, SFB: s[11].id, F: s[11].id,
}

/** One entry's saved rows: every bowl on `side`, then the bracket. */
function savedPicks(entryId: string, side: 'away' | 'home', bracket: SlotPicks): SavedPickRow[] {
  return [
    ...sheet.bowls.map(g => ({ entry_id: entryId, game_id: g.id, team_id: g[side]!.id })),
    ...sheet.playoff.map(g => ({ entry_id: entryId, game_id: g.id, team_id: bracket[g.slot!]! })),
  ]
}
const bowlPicksOf = (side: 'away' | 'home') => Object.fromEntries(sheet.bowls.map(g => [g.id, g[side]!.id]))

type Row = Record<string, unknown>
const MAX_ROWS = 1000

/**
 * An in-memory stand-in for the Supabase calls these functions make. Filters, ordering and
 * column lists are applied for real, so a query that forgets a filter or selects too much shows.
 */
function memoryAdmin(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = Object.fromEntries(Object.entries(seed).map(([t, rows]) => [t, rows.map(r => ({ ...r }))]))
  const updates: Array<{ table: string; values: Row; ids: unknown[] }> = []
  const admin = {
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = []
      let columns = '*'
      let head = false
      let patch: Row | null = null
      const orders: Array<{ column: string; ascending: boolean }> = []
      let window: [number, number] | null = null

      const matching = () => {
        const rows = (tables[table] ?? []).filter(r => filters.every(f => f(r)))
        const sorted = orders.length === 0 ? rows : [...rows].sort((a, b) => {
          for (const { column, ascending } of orders) {
            if (a[column] === b[column]) continue
            return (String(a[column]) < String(b[column]) ? -1 : 1) * (ascending ? 1 : -1)
          }
          return 0
        })
        // Like the API: at most 1,000 rows per request, however many match.
        const [from, to] = window ?? [0, MAX_ROWS - 1]
        return sorted.slice(from, Math.min(to, from + MAX_ROWS - 1) + 1)
      }
      const project = (r: Row): Row =>
        columns === '*' ? { ...r } : Object.fromEntries(columns.split(',').map(c => c.trim()).map(c => [c, r[c]]))
      const run = () => {
        const rows = matching()
        if (patch) {
          for (const r of rows) Object.assign(r, patch)
          updates.push({ table, values: patch, ids: rows.map(r => r.id) })
          return { data: null, error: null }
        }
        if (head) return { data: null, count: rows.length, error: null }
        return { data: rows.map(project), error: null }
      }

      const b = {
        select(cols = '*', opts?: { head?: boolean }) { columns = cols; head = !!opts?.head; return b },
        update(values: Row) { patch = values; return b },
        eq(column: string, value: unknown) { filters.push(r => r[column] === value); return b },
        in(column: string, values: unknown[]) { filters.push(r => values.includes(r[column])); return b },
        order(column: string, opts?: { ascending?: boolean }) { orders.push({ column, ascending: opts?.ascending !== false }); return b },
        range(from: number, to: number) { window = [from, to]; return b },
        // Only the forms server.ts uses: `col.is.null` and `col.lt.<ISO time>`.
        or(expr: string) {
          const terms = expr.split(',').map(t => {
            const [column, op, ...rest] = t.split('.')
            const value = rest.join('.')
            if (op === 'is' && value === 'null') return (r: Row) => r[column] == null
            if (op === 'lt') return (r: Row) => r[column] != null && String(r[column]) < value
            throw new Error(`fake admin: unsupported or() term ${t}`)
          })
          filters.push(r => terms.some(t => t(r)))
          return b
        },
        maybeSingle: async () => {
          const { data, error } = run()
          if (data && data.length > 1) return { data: null, error: { message: 'more than one row' } }
          return { data: data?.[0] ?? null, error }
        },
        then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
          return Promise.resolve(run()).then(resolve, reject)
        },
      }
      return b
    },
  }
  return { admin: admin as unknown as Admin, tables, updates }
}

/** Fails the test if anything at all is asked of it. */
const untouchable = new Proxy({}, {
  get(_t, prop) { throw new Error(`the database was touched (${String(prop)})`) },
}) as unknown as Admin

function entrant(over: Row): Row {
  return {
    bowl_pool_id: poolA.id, active: true, last_seen_at: null, created_at: '2026-12-06T00:00:00.000Z',
    confirmation_sent_at: null, confirmation_error: null, ...over,
  }
}

function world(over: { poolA?: Partial<BowlPoolRow>; patLastSeen?: string | null; patEntries?: boolean; extraPicks?: Row[] } = {}) {
  const entries: Row[] = [
    // Inserted newest first: the page lists them oldest first.
    { id: 'ey-2', bowl_pool_id: poolA.id, entrant_id: 'en-pat', entry_name: 'Pat Two', tiebreaker: 61, submitted_at: '2026-12-07T10:00:00.000Z', updated_at: '2026-12-07T10:00:00.000Z' },
    { id: 'ey-1', bowl_pool_id: poolA.id, entrant_id: 'en-pat', entry_name: 'Pat One', tiebreaker: 52, submitted_at: '2026-12-06T10:00:00.000Z', updated_at: '2026-12-06T10:00:00.000Z' },
  ]
  return memoryAdmin({
    bowl_pools: [{ ...poolA, ...over.poolA }, poolB],
    pools: [{ id: 'pool-a', name: 'Pool A', status: 'open' }, { id: 'pool-b', name: 'Pool B', status: 'open' }],
    bowl_games: [...gamesA, ...rows2025.map(g => ({ ...g, bowl_pool_id: poolB.id }))],
    bowl_entrants: [
      entrant({ id: 'en-pat', name: 'Pat', email: 'pat@example.com', access_token: TOKEN, last_seen_at: over.patLastSeen ?? null }),
      entrant({ id: 'en-sam', name: 'Sam', email: 'sam@example.com', access_token: OTHER_TOKEN }),
      entrant({ id: 'en-dee', name: 'Dee', email: 'dee@example.com', access_token: DISABLED_TOKEN, active: false }),
      entrant({ id: 'en-pat-b', bowl_pool_id: poolB.id, name: 'Pat', email: 'pat@example.com', access_token: POOL_B_TOKEN }),
    ],
    bowl_entries: [
      ...(over.patEntries === false ? [] : entries),
      { id: 'ey-sam', bowl_pool_id: poolA.id, entrant_id: 'en-sam', entry_name: 'Sam Secret', tiebreaker: 40, submitted_at: '2026-12-06T09:00:00.000Z', updated_at: '2026-12-06T09:00:00.000Z' },
      { id: 'ey-dee', bowl_pool_id: poolA.id, entrant_id: 'en-dee', entry_name: 'Dee Gone', tiebreaker: 30, submitted_at: '2026-12-06T08:00:00.000Z', updated_at: '2026-12-06T08:00:00.000Z' },
      { id: 'ey-b', bowl_pool_id: poolB.id, entrant_id: 'en-pat-b', entry_name: 'Pat Elsewhere', tiebreaker: 70, submitted_at: '2026-12-06T11:00:00.000Z', updated_at: '2026-12-06T11:00:00.000Z' },
    ],
    bowl_picks: [
      ...savedPicks('ey-1', 'away', bracketOne),
      ...savedPicks('ey-2', 'home', bracketTwo),
      ...savedPicks('ey-sam', 'home', bracketOne),
      ...savedPicks('ey-b', 'away', bracketTwo),
      ...(over.extraPicks ?? []),
    ],
  })
}

afterEach(() => { vi.restoreAllMocks() })

describe('isEntrantToken', () => {
  it('accepts 48 lowercase hex characters and nothing else', () => {
    expect(isEntrantToken(TOKEN)).toBe(true)
    expect(isEntrantToken('0123456789abcdef'.repeat(3))).toBe(true)
    for (const bad of ['', 'abc', TOKEN.slice(1), TOKEN + 'a', TOKEN.toUpperCase(), 'g' + TOKEN.slice(1), ` ${TOKEN}`, `${TOKEN}\n`, `${TOKEN.slice(0, 40)}' or 1=1`]) {
      expect(isEntrantToken(bad), JSON.stringify(bad)).toBe(false)
    }
  })
})

describe('getEntrantByToken', () => {
  it('turns down a malformed token without touching the database', async () => {
    for (const bad of ['', 'not-a-token', TOKEN.toUpperCase(), TOKEN + '0', TOKEN.slice(2), `${TOKEN.slice(0, 47)}z`, `${TOKEN}%00`]) {
      await expect(getEntrantByToken(untouchable, 'pool-a', bad, NOW)).resolves.toBeNull()
    }
  })

  it('returns null for a well-formed token that matches no one', async () => {
    const { admin, updates } = world()
    expect(await getEntrantByToken(admin, 'pool-a', 'e'.repeat(48), NOW)).toBeNull()
    expect(updates).toEqual([])
  })

  it("returns null for a token used under another pool's slug, and stamps nothing", async () => {
    const { admin, updates } = world()
    expect(await getEntrantByToken(admin, 'pool-b', TOKEN, NOW)).toBeNull()
    expect(await getEntrantByToken(admin, 'pool-a', POOL_B_TOKEN, NOW)).toBeNull()
    expect(await getEntrantByToken(admin, 'no-such-pool', TOKEN, NOW)).toBeNull()
    expect(updates).toEqual([])
  })

  it('returns null for a disabled entrant', async () => {
    const { admin, updates } = world()
    expect(await getEntrantByToken(admin, 'pool-a', DISABLED_TOKEN, NOW)).toBeNull()
    expect(updates).toEqual([])
  })

  it("returns that entrant and only that entrant's entries, oldest first, without the token", async () => {
    const { admin } = world()
    const view = await getEntrantByToken(admin, 'pool-a', TOKEN, NOW)

    expect(view!.entrant).toEqual({ id: 'en-pat', name: 'Pat', email: 'pat@example.com' })
    expect(view!.poolName).toBe('Pool A')
    expect(view!.seasonYear).toBe(poolA.season_year)
    expect(view!.state).toBe('open')
    expect(view!.sheet).toEqual(buildSheet(poolA, 'Pool A', gamesA, 4))
    expect(view!.entries.map(e => [e.id, e.entryName, e.tiebreaker, e.submittedAt])).toEqual([
      ['ey-1', 'Pat One', 52, '2026-12-06T10:00:00.000Z'],
      ['ey-2', 'Pat Two', 61, '2026-12-07T10:00:00.000Z'],
    ])
    expect(view!.entries[1].champion).toBe(s[11].name)
    expect(view!.entries[1].picks).toHaveLength(sheet.bowls.length + 11)

    const text = JSON.stringify(view)
    expect(text).not.toContain(TOKEN)
    for (const other of ['Sam', 'sam@example.com', 'Sam Secret', 'Dee', 'Pat Elsewhere', 'ey-sam', 'ey-b']) expect(text).not.toContain(other)
  })

  it('lists the entries once entries are closed, with no sheet', async () => {
    const { admin } = world()
    const view = await getEntrantByToken(admin, 'pool-a', TOKEN, new Date(pool25.lock_at!))
    expect(view!.state).toBe('locked')
    expect(view!.beforeLock).toBe(false)
    expect(view!.sheet).toBeNull()
    expect(view!.entries.map(e => e.entryName)).toEqual(['Pat One', 'Pat Two'])
    expect(view!.entries[0].picks).toHaveLength(sheet.bowls.length + 11)
    expect(view!.entries[0].champion).toBe(s[1].name)
  })

  it('lists the entries when the commissioner has closed entries before the lock, with no sheet', async () => {
    const { admin } = world({ poolA: { entries_open: false } })
    const view = await getEntrantByToken(admin, 'pool-a', TOKEN, NOW)
    expect(view!.state).toBe('not_open')
    expect(view!.beforeLock).toBe(true)
    expect(view!.sheet).toEqual(buildSheet({ ...poolA, entries_open: false }, 'Pool A', gamesA, 4))
    expect(view!.entries).toHaveLength(2)
  })

  it('says whether picks can still change and whether whole edits are allowed', async () => {
    const before = await getEntrantByToken(world({ poolA: { allow_edits: true } }).admin, 'pool-a', TOKEN, NOW)
    expect([before!.beforeLock, before!.allowEdits]).toEqual([true, true])
    const after = await getEntrantByToken(world().admin, 'pool-a', TOKEN, new Date(pool25.lock_at!))
    expect(after!.beforeLock).toBe(false)
  })

  it('returns an entrant with no entries left as an empty list', async () => {
    const { admin } = world({ patEntries: false })
    const view = await getEntrantByToken(admin, 'pool-a', TOKEN, NOW)
    expect(view!.entrant.name).toBe('Pat')
    expect(view!.entries).toEqual([])
  })

  it('reads every pick when there are more rows than one API page serves', async () => {
    // 1,050 rows for ey-1 (46 real + 1,004 for games that are gone), then ey-2's 46 after them:
    // a single unpaged request stops at 1,000 rows and loses ey-2's picks.
    const filler = Array.from({ length: 1004 }, (_, i) => ({ entry_id: 'ey-1', game_id: `gone-${String(i).padStart(4, '0')}`, team_id: 'x' }))
    const { admin } = world({ extraPicks: filler })
    const view = await getEntrantByToken(admin, 'pool-a', TOKEN, NOW)
    expect(view!.entries.map(e => e.picks.length)).toEqual([sheet.bowls.length + 11, sheet.bowls.length + 11])
    expect(view!.entries[1].champion).toBe(s[11].name)
  })

  it('stops at a short page and asks for no more than it needs', async () => {
    const { admin } = world()
    const spy = vi.spyOn(admin, 'from')
    await getEntrantByToken(admin, 'pool-a', TOKEN, NOW)
    expect(spy.mock.calls.filter(([t]) => t === 'bowl_picks')).toHaveLength(1)
  })

  describe('last_seen_at', () => {
    const seen = async (lastSeen: string | null) => {
      const { admin, tables } = world({ patLastSeen: lastSeen })
      await getEntrantByToken(admin, 'pool-a', TOKEN, NOW)
      return tables.bowl_entrants.find(r => r.id === 'en-pat')!.last_seen_at
    }
    const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString()

    it('is stamped on the first visit', async () => {
      expect(await seen(null)).toBe(NOW.toISOString())
    })

    it('is left alone within ten minutes of the last stamp', async () => {
      expect(await seen(minutesAgo(5))).toBe(minutesAgo(5))
    })

    it('is stamped again after ten minutes', async () => {
      expect(await seen(minutesAgo(11))).toBe(NOW.toISOString())
    })

    it('stamps only that entrant', async () => {
      const { admin, updates } = world()
      await getEntrantByToken(admin, 'pool-a', TOKEN, NOW)
      expect(updates).toEqual([{ table: 'bowl_entrants', values: { last_seen_at: NOW.toISOString() }, ids: ['en-pat'] }])
    })
  })
})

describe('entrantEntries', () => {
  const rows: SavedEntryRow[] = [
    { id: 'ey-1', entry_name: 'Pat One', tiebreaker: 52, submitted_at: '2026-12-06T10:00:00.000Z' },
    { id: 'ey-2', entry_name: 'Pat Two', tiebreaker: 61, submitted_at: '2026-12-07T10:00:00.000Z' },
  ]
  const picks = [...savedPicks('ey-1', 'away', bracketOne), ...savedPicks('ey-2', 'home', bracketTwo)]

  it("labels each entry's picks exactly as the done screen does, with each game's round", () => {
    const [one, two] = entrantEntries(rows, picks, sheet, true)
    const doneOne = donePicks(sheet, { bowlPicks: bowlPicksOf('away'), bracket: bracketOne }, 'America/New_York')
    const doneTwo = donePicks(sheet, { bowlPicks: bowlPicksOf('home'), bracket: bracketTwo }, 'America/New_York')

    expect(one.picks.map(({ game, team }) => ({ game, team }))).toEqual(doneOne.picks)
    expect(one.champion).toBe(doneOne.champion)
    expect(two.picks.map(({ game, team }) => ({ game, team }))).toEqual(doneTwo.picks)
    expect(two.champion).toBe(doneTwo.champion)
    expect(one.picks.map(p => p.round)).toEqual([...sheet.bowls.map(() => 'bowl'), ...PLAYOFF_ORDER.map(roundOf)])
  })

  it('keeps the entry fields', () => {
    expect(entrantEntries(rows, picks, sheet, true).map(({ id, entryName, tiebreaker, submittedAt }) => ({ id, entryName, tiebreaker, submittedAt }))).toEqual([
      { id: 'ey-1', entryName: 'Pat One', tiebreaker: 52, submittedAt: '2026-12-06T10:00:00.000Z' },
      { id: 'ey-2', entryName: 'Pat Two', tiebreaker: 61, submittedAt: '2026-12-07T10:00:00.000Z' },
    ])
  })

  it('leaves out a pick for a game that is no longer on the sheet', () => {
    const dropped = sheet.bowls[0]
    const smaller: Sheet = { ...sheet, bowls: sheet.bowls.slice(1) }
    const [one] = entrantEntries(rows, picks, smaller, true)
    expect(one.picks).toHaveLength(sheet.bowls.length - 1 + 11)
    expect(one.picks.some(p => p.game === dropped.name)).toBe(false)
  })

  it('lists an entry with no picks found as an empty list, and every entry without picks when there is no sheet', () => {
    expect(entrantEntries(rows, savedPicks('ey-1', 'away', bracketOne), sheet, true)[1]).toMatchObject({ id: 'ey-2', picks: [], champion: '' })
    expect(entrantEntries(rows, picks, null, true).map(e => [e.entryName, e.picks, e.champion])).toEqual([
      ['Pat One', [], ''],
      ['Pat Two', [], ''],
    ])
  })

  it('returns the saved picks split into bowl picks and bracket', () => {
    const [one] = entrantEntries(rows, picks, sheet, true)
    expect(one.saved).toEqual({ bowlPicks: bowlPicksOf('away'), bracket: bracketOne })
    expect(one.needsPick).toEqual([])
  })

  it('lists the game whose saved pick is on a team that left, only before the lock', () => {
    const game = sheet.bowls[0]
    const gone = picks.map(p => (p.entry_id === 'ey-1' && p.game_id === game.id ? { ...p, team_id: 'left-team' } : p))
    expect(entrantEntries(rows, gone, sheet, true)[0].needsPick.map(g => g.id)).toEqual([game.id])
    expect(entrantEntries(rows, gone, sheet, true)[1].needsPick).toEqual([])
    expect(entrantEntries(rows, gone, sheet, false)[0].needsPick).toEqual([])
  })
})
