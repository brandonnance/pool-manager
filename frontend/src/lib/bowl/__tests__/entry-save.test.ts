import { describe, it, expect, vi, afterEach } from 'vitest'
import { mapSaveError, saveEntry, saveRefusal } from '../entry-save'
import type { Admin } from '../server'
import { ENTRY_STALE_SHEET_MESSAGE, STALE_SHEET_MESSAGE, buildSheet, validateSubmission } from '../entry-rules'
import type { SlotPicks } from '../bracket'
import type { BowlGameRow, BowlPoolRow } from '../sync'
import { pool25, rows2025 } from './helpers'

const NOW = new Date('2026-12-08T12:00:00.000Z') // before pool25's lock
const TOKEN = 'a'.repeat(48)
const OTHER_TOKEN = 'b'.repeat(48)
const DISABLED_TOKEN = 'c'.repeat(48)
const POOL_B_TOKEN = 'd'.repeat(48)

const poolA: BowlPoolRow = { ...pool25, id: 'bp-a', pool_id: 'pool-a', public_slug: 'pool-a', entries_open: true, allow_edits: true }
const poolB: BowlPoolRow = { ...pool25, id: 'bp-b', pool_id: 'pool-b', public_slug: 'pool-b', entries_open: true }
const gamesA: BowlGameRow[] = rows2025.map(g => ({ ...g, bowl_pool_id: poolA.id }))
const sheet = buildSheet(poolA, 'Pool A', gamesA, 0)
const s = sheet.seeds
const bracket: SlotPicks = {
  R1A: s[8].id, R1B: s[7].id, R1C: s[6].id, R1D: s[5].id,
  QFA: s[1].id, QFB: s[2].id, QFC: s[3].id, QFD: s[4].id,
  SFA: s[1].id, SFB: s[2].id, F: s[1].id,
}

type Row = Record<string, unknown>
type RpcResult = { data?: unknown; error: { message: string } | null }

/** An in-memory stand-in for the Supabase calls getEntrantByToken makes, plus a recording rpc. */
function fake(opts: { poolA?: Partial<BowlPoolRow>; picks?: Row[]; rpc?: RpcResult } = {}) {
  const entrant = (over: Row): Row => ({ bowl_pool_id: poolA.id, active: true, last_seen_at: new Date(NOW).toISOString(), ...over })
  const tables: Record<string, Row[]> = {
    bowl_pools: [{ ...poolA, ...opts.poolA }, poolB],
    pools: [{ id: 'pool-a', name: 'Pool A', status: 'open' }, { id: 'pool-b', name: 'Pool B', status: 'open' }],
    bowl_games: [...gamesA, ...rows2025.map(g => ({ ...g, bowl_pool_id: poolB.id }))],
    bowl_entrants: [
      entrant({ id: 'en-pat', name: 'Pat', email: 'pat@example.com', access_token: TOKEN }),
      entrant({ id: 'en-sam', name: 'Sam', email: 'sam@example.com', access_token: OTHER_TOKEN }),
      entrant({ id: 'en-dee', name: 'Dee', email: 'dee@example.com', access_token: DISABLED_TOKEN, active: false }),
      entrant({ id: 'en-pat-b', bowl_pool_id: poolB.id, name: 'Pat', email: 'pat@example.com', access_token: POOL_B_TOKEN }),
    ],
    bowl_entries: [
      { id: 'ey-1', bowl_pool_id: poolA.id, entrant_id: 'en-pat', entry_name: 'Pat One', tiebreaker: 52, submitted_at: '2026-12-06T10:00:00.000Z' },
      { id: 'ey-sam', bowl_pool_id: poolA.id, entrant_id: 'en-sam', entry_name: 'Sam One', tiebreaker: 40, submitted_at: '2026-12-06T09:00:00.000Z' },
      { id: 'ey-dee', bowl_pool_id: poolA.id, entrant_id: 'en-dee', entry_name: 'Dee One', tiebreaker: 30, submitted_at: '2026-12-06T08:00:00.000Z' },
      { id: 'ey-b', bowl_pool_id: poolB.id, entrant_id: 'en-pat-b', entry_name: 'Pat B', tiebreaker: 70, submitted_at: '2026-12-06T11:00:00.000Z' },
    ],
    bowl_picks: opts.picks ?? [],
  }
  const rpc = vi.fn(async (): Promise<RpcResult> => opts.rpc ?? { data: {}, error: null })
  const admin = {
    rpc,
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = []
      let head = false
      let patch: Row | null = null
      const run = () => {
        const rows = (tables[table] ?? []).filter(r => filters.every(f => f(r)))
        if (patch) { for (const r of rows) Object.assign(r, patch); return { data: null, error: null } }
        if (head) return { data: null, count: rows.length, error: null }
        return { data: rows.map(r => ({ ...r })), error: null }
      }
      const b = {
        select(_cols?: string, o?: { head?: boolean }) { head = !!o?.head; return b },
        update(values: Row) { patch = values; return b },
        eq(c: string, v: unknown) { filters.push(r => r[c] === v); return b },
        in(c: string, vs: unknown[]) { filters.push(r => vs.includes(r[c])); return b },
        order() { return b },
        range() { return b },
        or() { return b },
        maybeSingle: async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error } },
        then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(run()).then(resolve, reject),
      }
      return b
    },
  } as unknown as Admin
  return { admin, rpc }
}

/** Pat's entry ey-1 holds a pick on every bowl except the first, which sits on a team that left. */
const owedFirst = (): Row[] => [
  ...sheet.bowls.slice(1).map(g => ({ entry_id: 'ey-1', game_id: g.id, team_id: g.away!.id })),
  { entry_id: 'ey-1', game_id: sheet.bowls[0].id, team_id: 'left-team' },
  ...sheet.playoff.map(g => ({ entry_id: 'ey-1', game_id: g.id, team_id: bracket[g.slot!]! })),
]
const owed = sheet.bowls[0]
const repick = (over: Row = {}) => ({ entryId: 'ey-1', action: 'repick', picks: { [owed.id]: owed.home!.id }, version: sheet.version, ...over })
const edit = (over: Row = {}) => ({
  entryId: 'ey-1', action: 'edit', entryName: '  Pat   Edited ', tiebreaker: '61',
  bowlPicks: Object.fromEntries(sheet.bowls.map(g => [g.id, g.home!.id])), bracket, version: sheet.version, ...over,
})

afterEach(() => { vi.restoreAllMocks() })

describe('saveEntry: re-pick', () => {
  it('saves a pick for an owed game with the entry\'s own name and tiebreaker', async () => {
    const { admin, rpc } = fake({ picks: owedFirst() })
    expect(await saveEntry(admin, 'pool-a', TOKEN, repick(), NOW)).toEqual({ ok: true, entryId: 'ey-1' })
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('bowl_save_entry_picks', {
      p_entry_id: 'ey-1', p_entrant_id: 'en-pat', p_replace: false,
      p_entry_name: 'Pat One', p_tiebreaker: 52,
      p_picks: [{ game_id: owed.id, team_id: owed.home!.id }],
    })
  })

  it('is accepted with entries closed and the lock an hour away', async () => {
    const { admin, rpc } = fake({ picks: owedFirst(), poolA: { entries_open: false } })
    expect(await saveEntry(admin, 'pool-a', TOKEN, repick(), new Date(Date.parse(pool25.lock_at!) - 3_600_000))).toMatchObject({ ok: true })
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('is locked at the lock instant, and never reaches the database function', async () => {
    const { admin, rpc } = fake({ picks: owedFirst() })
    expect(await saveEntry(admin, 'pool-a', TOKEN, repick(), new Date(pool25.lock_at!))).toEqual(saveRefusal('locked'))
    expect(rpc).not.toHaveBeenCalled()
  })

  it("is not found for another person's entry in the same pool", async () => {
    const { admin, rpc } = fake({ picks: owedFirst() })
    expect(await saveEntry(admin, 'pool-a', TOKEN, repick({ entryId: 'ey-sam' }), NOW)).toEqual(saveRefusal('not_found'))
    expect(await saveEntry(admin, 'pool-a', TOKEN, repick({ entryId: 42 }), NOW)).toEqual(saveRefusal('not_found'))
    expect(rpc).not.toHaveBeenCalled()
  })

  it('is not found for a malformed, unknown, disabled or other-pool token', async () => {
    const { admin, rpc } = fake({ picks: owedFirst() })
    for (const token of ['nope', 'e'.repeat(48), DISABLED_TOKEN, POOL_B_TOKEN]) {
      expect(await saveEntry(admin, 'pool-a', token, repick(), NOW), token).toEqual(saveRefusal('not_found'))
    }
    expect(await saveEntry(admin, 'pool-a', TOKEN, 'not an object', NOW)).toEqual(saveRefusal('not_found'))
    expect(rpc).not.toHaveBeenCalled()
  })

  it('is not found for an unknown action', async () => {
    const { admin, rpc } = fake({ picks: owedFirst() })
    expect(await saveEntry(admin, 'pool-a', TOKEN, repick({ action: 'delete' }), NOW)).toEqual(saveRefusal('not_found'))
    expect(rpc).not.toHaveBeenCalled()
  })

  it('is a 400 for a game that is not owed, and for an old version, without calling the function', async () => {
    const { admin, rpc } = fake({ picks: owedFirst() })
    const other = sheet.bowls[1]
    expect(await saveEntry(admin, 'pool-a', TOKEN, repick({ picks: { [other.id]: other.home!.id } }), NOW))
      .toMatchObject({ ok: false, status: 400, errors: [{ code: 'invalid_pick', gameId: other.id }] })
    expect(await saveEntry(admin, 'pool-a', TOKEN, repick({ version: 'old' }), NOW))
      .toMatchObject({ ok: false, status: 400, errors: [{ code: 'stale_sheet' }] })
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('saveEntry: edit', () => {
  it('is refused when the pool does not allow edits, without calling the function', async () => {
    const { admin, rpc } = fake({ poolA: { allow_edits: false } })
    expect(await saveEntry(admin, 'pool-a', TOKEN, edit(), NOW)).toEqual(saveRefusal('edits_off'))
    expect(rpc).not.toHaveBeenCalled()
  })

  it('sends the normalized entry with one pick per bowl and per playoff slot, ignoring any name or email in the request', async () => {
    const { admin, rpc } = fake()
    const r = await saveEntry(admin, 'pool-a', TOKEN, edit({ name: 'Mallory', email: 'not an email' }), NOW)
    expect(r).toEqual({ ok: true, entryId: 'ey-1' })
    const args = (rpc.mock.calls[0] as unknown as [string, Record<string, unknown>])[1]
    expect(args).toMatchObject({ p_entry_id: 'ey-1', p_entrant_id: 'en-pat', p_replace: true, p_entry_name: 'Pat Edited', p_tiebreaker: 61 })
    const picks = args.p_picks as Array<{ game_id: string; team_id: string }>
    expect(picks).toHaveLength(sheet.bowls.length + sheet.playoff.length)
    expect(picks.every(p => Object.keys(p).sort().join() === 'game_id,team_id')).toBe(true)
  })

  it('is a 400 with a missing_pick error when a bowl pick is missing', async () => {
    const { admin, rpc } = fake()
    const bowlPicks = Object.fromEntries(sheet.bowls.slice(1).map(g => [g.id, g.home!.id]))
    expect(await saveEntry(admin, 'pool-a', TOKEN, edit({ bowlPicks }), NOW))
      .toMatchObject({ ok: false, status: 400, errors: [{ code: 'missing_pick', gameId: sheet.bowls[0].id }] })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('is a 400 stale_sheet for an old version', async () => {
    const { admin, rpc } = fake()
    const r = await saveEntry(admin, 'pool-a', TOKEN, edit({ version: 'old' }), NOW)
    expect(r).toMatchObject({ ok: false, status: 400 })
    expect(r.ok === false && r.status === 400 && r.errors[0].code).toBe('stale_sheet')
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('saveEntry: the stale-sheet message', () => {
  // Nothing on the private page is kept on the device, so the message must not say it is.
  it('re-pick, edit and a raised stale_sheet all say to press Reload and save again, never "saved on this device"', async () => {
    const stale = { ok: false, status: 400, errors: [{ code: 'stale_sheet', message: ENTRY_STALE_SHEET_MESSAGE }] }
    expect(ENTRY_STALE_SHEET_MESSAGE).toBe('The games changed since you opened this. Press Reload, then check your picks and save again.')
    expect(await saveEntry(fake({ picks: owedFirst() }).admin, 'pool-a', TOKEN, repick({ version: 'old' }), NOW)).toEqual(stale)
    expect(await saveEntry(fake().admin, 'pool-a', TOKEN, edit({ version: 'old' }), NOW)).toEqual(stale)
    const raised = fake({ picks: owedFirst(), rpc: { error: { message: 'stale_sheet' } } }).admin
    expect(await saveEntry(raised, 'pool-a', TOKEN, repick(), NOW)).toEqual(stale)
    expect(mapSaveError('stale_sheet')).toEqual(stale)
  })

  it('the public sheet keeps its own message', () => {
    expect(STALE_SHEET_MESSAGE).toBe('The sheet changed since you opened it. Reload to see the latest games. Your picks are saved on this device.')
    expect(validateSubmission({ version: 'old' } as never, sheet)).toEqual({ ok: false, errors: [{ code: 'stale_sheet', message: STALE_SHEET_MESSAGE }] })
  })
})

describe('saveEntry: what the database function raises', () => {
  const raised = async (message: string) => saveEntry(fake({ picks: owedFirst(), rpc: { error: { message } } }).admin, 'pool-a', TOKEN, repick(), NOW)

  it('maps each raised message to its result', async () => {
    expect(await raised('not_found')).toEqual(saveRefusal('not_found'))
    expect(await raised('entrant_disabled')).toEqual(saveRefusal('not_found'))
    expect(await raised('locked')).toEqual(saveRefusal('locked'))
    expect(await raised('edits_off')).toEqual(saveRefusal('edits_off'))
    expect(await raised('not_needed')).toEqual(saveRefusal('not_needed'))
    expect(await raised('entry_name_taken')).toEqual(saveRefusal('entry_name_taken'))
    expect(await raised('stale_sheet')).toMatchObject({ ok: false, status: 400, errors: [{ code: 'stale_sheet' }] })
  })

  it('throws on anything else', async () => {
    await expect(raised('connection reset by peer')).rejects.toThrow('connection reset by peer')
  })
})

describe('saveRefusal and mapSaveError', () => {
  it('carry the player-facing messages', () => {
    expect(saveRefusal('not_found')).toEqual({ ok: false, status: 404, code: 'not_found', message: 'Entry not found.' })
    expect(saveRefusal('locked')).toMatchObject({ status: 409, message: 'Picks are locked. The first game has kicked off.' })
    expect(saveRefusal('edits_off')).toMatchObject({ status: 409, message: "Changing picks isn't turned on for this pool." })
    expect(saveRefusal('not_needed')).toMatchObject({ status: 409, message: 'That game already has your pick.' })
    expect(saveRefusal('entry_name_taken')).toMatchObject({ status: 409, message: 'That entry name is taken. Pick another.' })
  })

  it('finds a code inside a wrapped message and ignores lookalikes', () => {
    expect(mapSaveError('ERROR: not_needed (P0001)')).toEqual(saveRefusal('not_needed'))
    expect(mapSaveError('deadlock detected: process locked_out')).toBeNull()
    expect(mapSaveError('')).toBeNull()
  })
})
