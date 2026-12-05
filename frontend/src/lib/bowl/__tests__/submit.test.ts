import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mapSubmitError, submitEntry, type Admin } from '../server'
import { buildSheet, type SubmissionInput } from '../entry-rules'
import type { SlotPicks } from '../bracket'
import type { BowlGameRow, BowlPoolRow } from '../sync'
import { pool25, rows2025 } from './helpers'

describe('mapSubmitError', () => {
  it('maps each raised code to its result', () => {
    expect(mapSubmitError('not_found', 1)).toEqual({ ok: false, status: 404, code: 'not_found', message: 'Pool not found.' })
    expect(mapSubmitError('not_open', 1)).toMatchObject({ status: 409, code: 'not_open', message: "Entries aren't open right now." })
    expect(mapSubmitError('locked', 1)).toMatchObject({ status: 409, code: 'locked', message: 'Entries are closed. The first game has kicked off.' })
    expect(mapSubmitError('entry_name_taken', 1)).toMatchObject({ status: 409, code: 'entry_name_taken', message: 'That entry name is taken. Pick another.' })
    expect(mapSubmitError('entrant_disabled', 1)).toMatchObject({ status: 409, code: 'entrant_disabled', message: "This email can't add entries. Ask the commissioner." })
  })

  it('puts the pool limit in the entry_cap message', () => {
    expect(mapSubmitError('entry_cap', 3)).toMatchObject({ status: 409, code: 'entry_cap', message: 'This email has reached the limit of 3 entries.' })
  })

  it('finds the code inside a wrapped error message', () => {
    expect(mapSubmitError('ERROR: entry_name_taken (P0001)', 1)).toMatchObject({ code: 'entry_name_taken' })
  })

  it('does not turn an unknown message into a refusal', () => {
    expect(mapSubmitError('connection reset by peer', 1)).toBeNull()
    expect(mapSubmitError('deadlock detected: process locked_out', 1)).toBeNull()
    expect(mapSubmitError('', 1)).toBeNull()
  })
})

describe('submitEntry', () => {
  const NOW = new Date('2026-12-08T12:00:00Z')
  const sheet = buildSheet(pool25, 'P', rows2025, 0)

  // The fake database has no entrant row to email, so the confirmation fails and logs; a failed
  // email must not fail the submit.
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => { vi.restoreAllMocks() })

  function good(): SubmissionInput {
    const bowlPicks: Record<string, string> = {}
    for (const g of sheet.bowls) bowlPicks[g.id] = g.away!.id
    const s = sheet.seeds
    const bracket: SlotPicks = {
      R1A: s[8].id, R1B: s[7].id, R1C: s[6].id, R1D: s[5].id,
      QFA: s[1].id, QFB: s[2].id, QFC: s[3].id, QFD: s[4].id,
      SFA: s[1].id, SFB: s[2].id, F: s[1].id,
    }
    return { name: ' Pat ', email: 'Pat@Example.com', entryName: 'Pat   Picks', tiebreaker: '50', bowlPicks, bracket, version: sheet.version }
  }

  function fake(opts: { bowlPool?: Partial<BowlPoolRow>; status?: string; rpc?: { data?: unknown; error?: { message: string } } | null; games?: BowlGameRow[] } = {}) {
    const bowlPool = { ...pool25, entries_open: true, max_entries_per_email: 2, ...opts.bowlPool }
    const rpc = vi.fn(async () => opts.rpc ?? { data: { entrant_id: 'en1', entry_id: 'ey1', is_new_entrant: true }, error: null })
    const tables: Record<string, unknown> = {
      bowl_pools: bowlPool,
      pools: { id: 'pool-1', name: 'P', status: opts.status ?? 'open' },
    }
    const admin = {
      rpc,
      from(table: string) {
        const b = {
          select: () => b,
          eq: () => b,
          maybeSingle: async () => ({ data: tables[table] ?? null, error: null }),
          then: (resolve: (v: unknown) => unknown) =>
            Promise.resolve(table === 'bowl_games' ? { data: opts.games ?? rows2025, error: null } : { count: 7, error: null }).then(resolve),
        }
        return b
      },
    } as unknown as Admin
    return { admin, rpc }
  }

  it('refuses a locked pool without calling the database function', async () => {
    const { admin, rpc } = fake()
    const r = await submitEntry(admin, 'slug', good(), new Date(pool25.lock_at!))
    expect(r).toMatchObject({ ok: false, status: 409, code: 'locked' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('refuses a pool that is not open without calling the database function', async () => {
    const { admin, rpc } = fake({ bowlPool: { entries_open: false } })
    expect(await submitEntry(admin, 'slug', good(), NOW)).toMatchObject({ ok: false, status: 409, code: 'not_open' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('refuses as not_open when a playoff slot row is missing, without calling the database function', async () => {
    const { admin, rpc } = fake({ games: rows2025.filter(g => g.bracket_slot !== 'QFA') })
    expect(await submitEntry(admin, 'slug', good(), NOW)).toMatchObject({ ok: false, status: 409, code: 'not_open' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('returns 400 for an invalid entry without calling the database function', async () => {
    const { admin, rpc } = fake()
    const r = await submitEntry(admin, 'slug', { ...good(), entryName: '' }, NOW)
    expect(r).toMatchObject({ ok: false, status: 400, errors: [{ code: 'entry_name' }] })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('sends the normalized entry, not the raw request', async () => {
    const { admin, rpc } = fake()
    const r = await submitEntry(admin, 'slug', { ...good(), extra: 'x' } as SubmissionInput, NOW)
    expect(r).toEqual({ ok: true, entrantId: 'en1', entryId: 'ey1', isNewEntrant: true, entryName: 'Pat Picks', emailed: false })
    const args = rpc.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(args[0]).toBe('bowl_submit_entry')
    expect(args[1]).toMatchObject({ p_bowl_pool_id: pool25.id, p_email: 'pat@example.com', p_name: 'Pat', p_entry_name: 'Pat Picks', p_tiebreaker: 50 })
    const picks = args[1].p_picks as Array<{ game_id: string; team_id: string }>
    expect(picks).toHaveLength(35 + 11)
    expect(Object.keys(picks[0]).sort()).toEqual(['game_id', 'team_id'])
  })

  it('maps a raised refusal and uses the pool limit for entry_cap', async () => {
    const { admin } = fake({ rpc: { error: { message: 'entry_cap' } } })
    expect(await submitEntry(admin, 'slug', good(), NOW)).toMatchObject({ status: 409, code: 'entry_cap', message: 'This email has reached the limit of 2 entries.' })
  })

  it('throws on an unexpected database error instead of answering 409', async () => {
    const { admin } = fake({ rpc: { error: { message: 'connection reset by peer' } } })
    await expect(submitEntry(admin, 'slug', good(), NOW)).rejects.toThrow('connection reset by peer')
  })
})
