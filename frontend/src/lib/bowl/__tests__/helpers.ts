// Shared fixtures for the bowl sync tests (and later tasks' tests).
import { mapBowlEvent, extractSeeds, type MappedBowlGame } from '../espn'
import type { Seeds } from '../bracket'
import { planSync, type BowlGameRow, type BowlPoolRow, type SyncPlan } from '../sync'
import fx25 from './fixtures/espn-postseason-2025-final.json'
import fx26 from './fixtures/espn-postseason-2026-tbd.json'

export const y25 = (fx25.events as unknown[]).map(mapBowlEvent).filter(Boolean) as MappedBowlGame[]
export const y26 = (fx26.events as unknown[]).map(mapBowlEvent).filter(Boolean) as MappedBowlGame[]

export const NOW = new Date('2026-12-08T12:00:00Z')

export function pool(over: Partial<BowlPoolRow> = {}): BowlPoolRow {
  return {
    allow_edits: true,
    created_at: '2026-12-01T00:00:00+00:00',
    entries_open: false,
    id: 'p1',
    last_sync_error: null,
    last_synced_at: null,
    lock_at: null,
    lock_at_override: false,
    max_entries_per_email: 1,
    playoff_seeds: {},
    pool_id: 'pool-1',
    public_slug: 'slug',
    season_year: 2025,
    seeds_confirmed: false,
    sync_claimed_at: null,
    ...over,
  }
}

/** The rows after a plan is applied; inserts get ids 'new-0', 'new-1', ... */
export function apply(plan: SyncPlan, existing: BowlGameRow[]): BowlGameRow[] {
  const blank = {
    away_score: null, away_team: null, bracket_slot: null, clock: null, espn_event_id: null,
    home_score: null, home_team: null, included: true, kickoff_at: null, kickoff_tbd: false,
    last_synced_at: null, odds_details: null, odds_provider: null, pending_change: null,
    period: null, reopened_at: null, status: 'scheduled', void_reason: null, voided: false,
  }
  const patched = existing.map(r => {
    const u = plan.updates.find(x => x.id === r.id)
    return u ? ({ ...r, ...u.patch } as BowlGameRow) : r
  })
  const added = plan.inserts.map((ins, i) => ({ ...blank, ...ins, id: 'new-' + i }) as BowlGameRow)
  return [...patched, ...added]
}

export const rows2025 = apply(planSync(pool(), [], y25, NOW, 0), [])
export const seeds25 = extractSeeds(y25) as Seeds
export const pool25 = pool({ playoff_seeds: seeds25 as never, seeds_confirmed: true, lock_at: '2026-12-12T17:00:00.000Z' })

/**
 * The eleven playoff slot rows as the first sync makes them before ESPN has put a game in any
 * slot: placeholder names, no event, no kickoff, no teams. Ids are `slot-<slot>`.
 */
export const placeholderSlotRows: BowlGameRow[] = apply(planSync(pool(), [], [], NOW, 0), [])
  .map(r => ({ ...r, id: `slot-${r.bracket_slot}` }))

/** The 2025 bowls with every playoff slot still a placeholder. */
export const rowsPlaceholders = [...rows2025.filter(r => r.round === 'bowl'), ...placeholderSlotRows]

type Write = { table: string; op: 'update' | 'insert'; values: unknown; where: Record<string, unknown> }

/** Hand-rolled fake of just the Supabase calls server.ts makes. Records every write and its `eq` filters. */
export function recordingAdmin(opts: {
  pool: BowlPoolRow; games: BowlGameRow[]; claimWins?: boolean; gamesError?: { message: string }
  /** What a count of bowl_entries returns (0 when not given). */
  entryCount?: number; entriesError?: { message: string }
  /** The count comes back null with no error (an unknown count). */
  entryCountNull?: boolean
  /** The `pools` row getPublicPool reads (null without it, as before). */
  poolsRow?: { id: string; name: string; status: string }
  /** A bowl_pools lookup by public_slug finds nothing. */
  unknownSlug?: boolean
  /** Rows a non-count read of bowl_entries returns, each with its picks embedded as `bowl_picks`. */
  entries?: Array<{ id: string; entry_name: string; tiebreaker: number; bowl_picks: Array<{ game_id: string; team_id: string }> }>
  /** An update this returns an error for fails with it (it is still recorded in `writes`). */
  writeError?: (w: { table: string; values: unknown; where: Record<string, unknown> }) => { message: string } | null
}) {
  const writes: Write[] = []
  /** Every select that ran, by table. */
  const reads: string[] = []
  const rowsFor = (table: string) => (
    table === 'bowl_pools' ? opts.pool : table === 'bowl_games' ? opts.games : table === 'pools' ? (opts.poolsRow ?? null) : null
  )
  return {
    writes,
    reads,
    from(table: string) {
      let op: 'select' | 'update' | 'insert' = 'select'
      let values: unknown
      const where: Record<string, unknown> = {}
      let claimCutoff: string | null = null // from the `sync_claimed_at.lt.<cutoff>` arm of an or() filter
      let head = false
      let window: [number, number] | null = null
      const record = () => { if (op !== 'select') writes.push({ table, op, values, where }); else reads.push(table) }
      const b = {
        select(_cols?: string, o?: { head?: boolean }) { head = !!o?.head; return b },
        range(from: number, to: number) { window = [from, to]; return b },
        update(v: unknown) { op = 'update'; values = v; return b },
        insert(v: unknown) { op = 'insert'; values = v; return b },
        eq(col: string, val: unknown) { where[col] = val; return b },
        or(f: string) { claimCutoff = /sync_claimed_at\.lt\.([^,]+)/.exec(f)?.[1] ?? null; return b },
        order() { return b },
        single: async () => { reads.push(table); return { data: rowsFor(table), error: null } },
        maybeSingle: async () => {
          record()
          if (op === 'select' && table === 'bowl_pools' && opts.unknownSlug && 'public_slug' in where) return { data: null, error: null }
          if (op === 'update') {
            // A claim filter is honored: a claim stamped at or after the cutoff is still held.
            const held = claimCutoff !== null && opts.pool.sync_claimed_at !== null && Date.parse(opts.pool.sync_claimed_at) >= Date.parse(claimCutoff)
            return { data: opts.claimWins === false || held ? null : { id: opts.pool.id }, error: null }
          }
          return { data: rowsFor(table), error: null }
        },
        then(resolve: (v: unknown) => unknown) {
          record()
          const writeError = op === 'update' ? opts.writeError?.({ table, values, where }) : null
          if (writeError) return Promise.resolve({ error: writeError }).then(resolve)
          if (op === 'select' && table === 'bowl_games' && opts.gamesError) {
            return Promise.resolve({ data: null, error: opts.gamesError }).then(resolve)
          }
          if (op === 'select' && table === 'bowl_entries' && !head && opts.entries) {
            const all = opts.entries
            return Promise.resolve({ data: window ? all.slice(window[0], window[1] + 1) : all, error: null }).then(resolve)
          }
          if (op === 'select' && table === 'bowl_entries') {
            const res = opts.entriesError ? { count: null, error: opts.entriesError } : { count: opts.entryCountNull ? null : (opts.entryCount ?? 0), error: null }
            return Promise.resolve(res).then(resolve)
          }
          return Promise.resolve(op === 'select' ? { data: rowsFor(table), error: null } : { error: null }).then(resolve)
        },
      }
      return b
    },
  }
}
