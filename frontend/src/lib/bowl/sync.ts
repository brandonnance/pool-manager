// Bowl Buster ESPN sync planner. Pure: no I/O. server.ts applies the plan.
//
// Safety rule: a sync never makes a destructive change on its own. A changed team
// or a cancellation is recorded as `pending_change` for the commissioner; teams and
// picks are left alone. TBD -> known team is normal filling.

import type { Database, Json } from '@/types/database'
import { SLOTS, roundOf, slotForEvent, type Seeds, type Slot, type TeamSnap } from './bracket'
import { extractSeeds, type MappedBowlGame } from './espn'

export type BowlGameRow = Database['public']['Tables']['bowl_games']['Row']
export type BowlPoolRow = Database['public']['Tables']['bowl_pools']['Row']
type GameInsert = Database['public']['Tables']['bowl_games']['Insert']
type GameUpdate = Database['public']['Tables']['bowl_games']['Update']

export type PendingChange =
  | { kind: 'team_change'; home_team: TeamSnap | null; away_team: TeamSnap | null; detected_at: string }
  | { kind: 'canceled'; detected_at: string }

export interface SyncPlan {
  inserts: GameInsert[]
  updates: Array<{ id: string; patch: GameUpdate }>
  seeds: Partial<Seeds> | null // null = leave the pool's seeds alone
  lockAt: string | null // null = leave the pool's lock_at alone
}

export const BACKGROUND_SYNC_STALE_MS = 15 * 60_000

/** Should a public page hit refresh from ESPN in the background? Never before the commissioner's first sync. */
export function shouldLazySync(pool: Pick<BowlPoolRow, 'last_synced_at'>, now: Date): boolean {
  if (!pool.last_synced_at) return false
  return now.getTime() - Date.parse(pool.last_synced_at) > BACKGROUND_SYNC_STALE_MS
}

// ---- JSON edges: the only places Json is cast to or from our shapes ----

export const asTeam = (j: Json | null | undefined): TeamSnap | null => (j ? (j as unknown as TeamSnap) : null)
export const asSeeds = (j: Json): Partial<Seeds> => (j && typeof j === 'object' && !Array.isArray(j) ? (j as unknown as Partial<Seeds>) : {})
const asPending = (j: Json | null | undefined): PendingChange | null => (j ? (j as unknown as PendingChange) : null)
const toJson = (v: TeamSnap | PendingChange): Json => v as unknown as Json

// ---- helpers ----

const SLOT_NAMES = { r1: 'First Round', qf: 'Quarterfinal', sf: 'Semifinal', final: 'National Championship' } as const

/** Earliest non-null kickoff among included, non-voided rows, compared as instants. */
export function earliestIncludedKickoff(
  rows: Array<Pick<BowlGameRow, 'included' | 'voided' | 'kickoff_at'>>,
): string | null {
  let best: string | null = null
  let bestMs = Infinity
  for (const r of rows) {
    if (!r.included || r.voided || !r.kickoff_at) continue
    const ms = Date.parse(r.kickoff_at)
    if (ms < bestMs) {
      bestMs = ms
      best = r.kickoff_at
    }
  }
  return best
}

function seedsEqual(a: Partial<Seeds>, b: Partial<Seeds>): boolean {
  for (let n = 1; n <= 12; n++) if (a[n]?.id !== b[n]?.id) return false
  return true
}

interface Stored {
  home: TeamSnap | null
  away: TeamSnap | null
  pending: PendingChange | null
}
const NOTHING_STORED: Stored = { home: null, away: null, pending: null }
const storedOf = (r: BowlGameRow): Stored => ({
  home: asTeam(r.home_team),
  away: asTeam(r.away_team),
  pending: asPending(r.pending_change),
})

interface SyncedFields {
  name: string
  kickoff_at: string
  kickoff_tbd: boolean
  home_score: number | null
  away_score: number | null
  status: string
  period: number | null
  clock: string | null
  last_synced_at: string
  pending_change: Json | null
  home_team?: Json
  away_team?: Json
  odds_details?: string
  odds_provider?: string
}

/** Everything a sync writes for one game, with the team guard applied against what is stored. */
function syncedFields(g: MappedBowlGame, stored: Stored, nowIso: string): SyncedFields {
  const out: SyncedFields = {
    name: g.name,
    kickoff_at: g.kickoff_at,
    kickoff_tbd: g.kickoff_tbd,
    home_score: g.home_score,
    away_score: g.away_score,
    status: g.status,
    period: g.period,
    clock: g.clock,
    last_synced_at: nowIso,
    pending_change: null,
  }
  if (g.odds_details !== null) out.odds_details = g.odds_details
  if (g.odds_provider !== null) out.odds_provider = g.odds_provider

  // A side conflicts when a stored team would be replaced by a different team or by TBD.
  const conflicts = (s: TeamSnap | null, m: TeamSnap | null) => s !== null && s.id !== m?.id
  const teamsChanged = conflicts(stored.home, g.home_team) || conflicts(stored.away, g.away_team)

  if (!teamsChanged) {
    if (g.home_team) out.home_team = toJson(g.home_team)
    if (g.away_team) out.away_team = toJson(g.away_team)
  }
  const kind = g.canceled ? 'canceled' : teamsChanged ? 'team_change' : null
  if (kind === 'canceled') {
    const detected_at = stored.pending?.kind === 'canceled' ? stored.pending.detected_at : nowIso
    out.pending_change = toJson({ kind, detected_at })
  } else if (kind === 'team_change') {
    const detected_at = stored.pending?.kind === 'team_change' ? stored.pending.detected_at : nowIso
    out.pending_change = toJson({ kind, home_team: g.home_team, away_team: g.away_team, detected_at })
  }
  return out
}

/** Every column an insert may set (all but `id`), at its column default. */
const BLANK_INSERT = {
  away_score: null,
  away_team: null,
  bracket_slot: null,
  clock: null,
  espn_event_id: null,
  home_score: null,
  home_team: null,
  included: true,
  kickoff_at: null,
  kickoff_tbd: false,
  last_synced_at: null,
  odds_details: null,
  odds_provider: null,
  pending_change: null,
  period: null,
  reopened_at: null,
  status: 'scheduled',
  void_reason: null,
  voided: false,
} satisfies Omit<GameInsert, 'id' | 'bowl_pool_id' | 'name' | 'round'>

// ---- the planner ----

export function planSync(pool: BowlPoolRow, existing: BowlGameRow[], mapped: MappedBowlGame[], now: Date): SyncPlan {
  const nowIso = now.toISOString()
  const inserts: GameInsert[] = []
  const updates: SyncPlan['updates'] = []

  const byEvent = new Map<string, BowlGameRow>()
  const slotRows = new Map<string, BowlGameRow>()
  for (const r of existing) {
    if (r.espn_event_id) byEvent.set(r.espn_event_id, r)
    if (r.bracket_slot) slotRows.set(r.bracket_slot, r)
  }

  // Playoff slot rows are created once, up front, so they exist for the commissioner even before ESPN names the teams.
  const slotInserts = new Map<Slot, GameInsert>()
  if (slotRows.size === 0) {
    for (const slot of SLOTS) {
      const round = roundOf(slot)
      slotInserts.set(slot, {
        bowl_pool_id: pool.id,
        bracket_slot: slot,
        round,
        name: SLOT_NAMES[round],
        espn_event_id: null,
        kickoff_at: null,
      })
    }
  }

  const seeds = pool.seeds_confirmed ? asSeeds(pool.playoff_seeds) : extractSeeds(mapped)
  const attached = new Set<Slot>()

  for (const g of mapped) {
    const row = byEvent.get(g.espn_event_id)
    if (row) {
      updates.push({ id: row.id, patch: syncedFields(g, storedOf(row), nowIso) })
      continue
    }
    if (g.round === 'bowl') {
      inserts.push({
        bowl_pool_id: pool.id,
        round: 'bowl',
        included: true,
        espn_event_id: g.espn_event_id,
        ...syncedFields(g, NOTHING_STORED, nowIso),
      })
      continue
    }
    const teamIds = [g.home_team, g.away_team].flatMap(t => (t ? [t.id] : []))
    const slot = slotForEvent(g.round, teamIds, seeds)
    if (!slot || attached.has(slot)) continue
    const pending = slotInserts.get(slot)
    if (pending) {
      Object.assign(pending, { espn_event_id: g.espn_event_id, ...syncedFields(g, NOTHING_STORED, nowIso) })
      attached.add(slot)
    } else {
      const slotRow = slotRows.get(slot)
      if (slotRow && slotRow.espn_event_id === null) {
        updates.push({
          id: slotRow.id,
          patch: { espn_event_id: g.espn_event_id, ...syncedFields(g, storedOf(slotRow), nowIso) },
        })
        attached.add(slot)
      }
    }
  }
  inserts.push(...slotInserts.values())
  // One insert call sends every row with the union of all columns, and a missing key becomes NULL
  // (not the column default). Give every row the same full key set so NOT NULL columns are always set.
  const fullInserts = inserts.map((i): GameInsert => ({ ...BLANK_INSERT, ...i }))

  // Seeds: follow ESPN until the commissioner confirms them.
  const extracted = extractSeeds(mapped)
  const seedsOut = !pool.seeds_confirmed && !seedsEqual(extracted, asSeeds(pool.playoff_seeds)) ? extracted : null

  // Lock time: the earliest included kickoff after this plan, unless the commissioner set it by hand.
  const patchById = new Map(updates.map(u => [u.id, u.patch]))
  const after = [
    ...existing.map(r => ({ ...r, kickoff_at: patchById.get(r.id)?.kickoff_at ?? r.kickoff_at })),
    ...fullInserts.map(i => ({ included: i.included ?? true, voided: i.voided ?? false, kickoff_at: i.kickoff_at ?? null })),
  ]
  const earliest = earliestIncludedKickoff(after)
  const unchanged =
    earliest === null || (pool.lock_at !== null && Date.parse(pool.lock_at) === Date.parse(earliest))
  const lockAt = pool.lock_at_override || unchanged ? null : earliest

  return { inserts: fullInserts, updates, seeds: seedsOut, lockAt }
}
