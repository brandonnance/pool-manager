// Bowl Buster ESPN sync planner. Pure: no I/O. server.ts applies the plan.
//
// Safety rule: once any entry exists, a sync never makes a destructive change on its own.
// A changed team or a cancellation is recorded as `pending_change` for the commissioner;
// teams and picks are left alone. While entries are closed and the pool has none, a changed team
// breaks no pick, so it is applied (with entries open, a first entry can land at any moment and
// the sheet is in use, so it is held). TBD -> known team is normal filling. A change of sides alone is
// always applied, with entries in or not (picks name teams, not sides): every stored team is still one
// of ESPN's two, whether the same two teams flipped or one known team moved as ESPN named the second
// (the later playoff rounds fill one team at a time). A changed team is a stored team ESPN replaced or
// now lists as TBD. A cancellation is always held.
// The teams overrule a match (spec §12.4): a playoff game whose named teams belong to another row moves
// to that row, with entries in or not, and the row it leaves lets go of it through `detachedSlotPatch`,
// which clears that row's stored teams too. No pick is touched: picks are kept by row and team.
// A bowl ESPN adds later joins the sheet only while entries are closed and there are none.
// A dropped row takes ESPN's teams directly and is never held; a voided row keeps its teams and is never held.

import type { Database, Json } from '@/types/database'
import { SLOTS, roundOf, slotForEvent, type Round, type Seeds, type Slot, type TeamSnap } from './bracket'
import { extractSeeds, type MappedBowlGame } from './espn'
import type { ScoreGame } from './scoring'

export type BowlGameRow = Database['public']['Tables']['bowl_games']['Row']
export type BowlPoolRow = Database['public']['Tables']['bowl_pools']['Row']
type GameInsert = Database['public']['Tables']['bowl_games']['Insert']
type GameUpdate = Database['public']['Tables']['bowl_games']['Update']

export type PendingChange =
  | { kind: 'team_change'; home_team: TeamSnap | null; away_team: TeamSnap | null; detected_at: string }
  // `unlisted`: ESPN did not mark the game canceled; it stopped listing it (see `unlistedBowls`).
  | { kind: 'canceled'; unlisted?: true; detected_at: string }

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

export const LIVE_SYNC_STALE_MS = 30_000
export const LIVE_WINDOW_BEFORE_MS = 10 * 60_000
export const LIVE_WINDOW_AFTER_MS = 8 * 60 * 60_000

type PlayRow = Pick<BowlGameRow, 'included' | 'voided' | 'status' | 'kickoff_at'>

/** True when some included, non-voided game is in progress, or is not final and kicked off (or kicks off) between now − 8 h and now + 10 min. */
export function gamesInPlay(games: PlayRow[], now: Date): boolean {
  const t = now.getTime()
  return games.some(g => {
    if (!g.included || g.voided || g.status === 'final') return false
    if (g.status === 'in_progress') return true
    if (!g.kickoff_at) return false
    const k = Date.parse(g.kickoff_at)
    return k <= t + LIVE_WINDOW_BEFORE_MS && k >= t - LIVE_WINDOW_AFTER_MS
  })
}

/** gamesInPlay, and the pool's last sync is null or older than LIVE_SYNC_STALE_MS. */
export function liveSyncDue(pool: Pick<BowlPoolRow, 'last_synced_at'>, games: PlayRow[], now: Date): boolean {
  if (!gamesInPlay(games, now)) return false
  return !pool.last_synced_at || now.getTime() - Date.parse(pool.last_synced_at) > LIVE_SYNC_STALE_MS
}

// ---- JSON edges: the only places Json is cast to or from our shapes ----

export const asTeam = (j: Json | null | undefined): TeamSnap | null => (j ? (j as unknown as TeamSnap) : null)
export const asSeeds = (j: Json): Partial<Seeds> => (j && typeof j === 'object' && !Array.isArray(j) ? (j as unknown as Partial<Seeds>) : {})
const asPending = (j: Json | null | undefined): PendingChange | null => (j ? (j as unknown as PendingChange) : null)
const toJson = (v: TeamSnap | PendingChange): Json => v as unknown as Json

/** The columns of a bowl_games row the scoring code reads (plus `included`, which says whether it counts). */
export type ScoreRow = Pick<BowlGameRow, 'id' | 'round' | 'status' | 'voided' | 'included' | 'home_team' | 'away_team' | 'home_score' | 'away_score'>

/** One bowl_games row as the scoring code reads it. Its teams are the stored snapshots. */
export function scoreGameOf(row: Omit<ScoreRow, 'included'>): ScoreGame & { home: TeamSnap | null; away: TeamSnap | null } {
  return {
    id: row.id,
    round: row.round as Round,
    status: row.status as ScoreGame['status'],
    voided: row.voided,
    home: asTeam(row.home_team),
    away: asTeam(row.away_team),
    homeScore: row.home_score,
    awayScore: row.away_score,
  }
}

/**
 * The games that count (rows with `included`) as the scoring code reads them: what `poolOver` and
 * `outcome` take. The one place rows become scoring games for "is the pool over".
 */
export function countedScoreGames(rows: ScoreRow[]): ScoreGame[] {
  return rows.filter(r => r.included).map(scoreGameOf)
}

// ---- helpers ----

const SLOT_NAMES = { r1: 'First Round', qf: 'Quarterfinal', sf: 'Semifinal', final: 'National Championship' } as const

/**
 * A playoff slot row let go of its ESPN event: the placeholder name and nothing else (no teams, scores,
 * kickoff or held change), so the next sync matches the slot again under the seeds then in force. Used
 * when the seeds are corrected, when the commissioner unmatches a row, and as the let-go write when the
 * teams overrule a match: a row that gives its game up to another row is written with this patch first,
 * so its stored teams are cleared, with entries in or not.
 */
export function detachedSlotPatch(round: Exclude<Round, 'bowl'>): GameUpdate {
  return {
    name: SLOT_NAMES[round],
    espn_event_id: null,
    home_team: null,
    away_team: null,
    kickoff_at: null,
    kickoff_tbd: false,
    status: 'scheduled',
    home_score: null,
    away_score: null,
    period: null,
    clock: null,
    odds_details: null,
    odds_provider: null,
    pending_change: null,
  }
}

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

/** Equal as the database holds them: a jsonb value comes back with its keys in another order. */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every(k => k in b && sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

/**
 * Does a planned update say anything the row does not hold already? `last_synced_at` alone does not
 * count (`bowl_pools.last_synced_at` is the time that is read), so a sync writes only the games ESPN
 * changed: rewriting all 45 took 2 to 5 seconds of a viewer's wait on every live refresh.
 */
export function changesRow(row: BowlGameRow, patch: GameUpdate): boolean {
  return Object.entries(patch).some(([key, value]) => {
    if (key === 'last_synced_at') return false
    const stored = row[key as keyof BowlGameRow]
    if (key === 'kickoff_at' && typeof stored === 'string' && typeof value === 'string') {
      return Date.parse(stored) !== Date.parse(value)
    }
    return !sameJson(stored, value)
  })
}

interface Stored {
  home: TeamSnap | null
  away: TeamSnap | null
  pending: PendingChange | null
  included: boolean
  voided: boolean
  /** The row holds both scores: of a finished game, or of one being played */
  scored: 'final' | 'running' | null
}
const NOTHING_STORED: Stored = { home: null, away: null, pending: null, included: true, voided: false, scored: null }
const storedOf = (r: BowlGameRow): Stored => ({
  home: asTeam(r.home_team),
  away: asTeam(r.away_team),
  pending: asPending(r.pending_change),
  included: r.included,
  voided: r.voided,
  scored: r.home_score === null || r.away_score === null ? null : r.status === 'final' ? 'final' : r.status === 'in_progress' ? 'running' : null,
})

interface SyncedFields {
  name: string
  kickoff_at: string
  kickoff_tbd: boolean
  home_score?: number | null
  away_score?: number | null
  status?: string
  period?: number | null
  clock?: string | null
  last_synced_at: string
  pending_change: Json | null
  home_team?: Json
  away_team?: Json
  odds_details?: string
  odds_provider?: string
}

/** The ids of the teams ESPN names in a game (none, one or both). */
const teamIdsOf = (g: MappedBowlGame): string[] => [g.home_team, g.away_team].flatMap(t => (t ? [t.id] : []))

/**
 * Every stored team is still one of ESPN's two teams: none was replaced or turned TBD, so at most the
 * sides changed (the same two teams flipped, or a known team moved as ESPN named the second).
 */
function sidesOnly(stored: Stored, g: MappedBowlGame): boolean {
  const listed = teamIdsOf(g)
  return [stored.home, stored.away].every(t => t === null || listed.includes(t.id))
}

/**
 * Everything a sync writes for one game, with the team guard applied against what is stored.
 * ESPN's home and away are applied as they are when only the sides changed (`sidesOnly`), with entries
 * in or not. A stored team ESPN replaced or lists as TBD is held as a team change, unless
 * `applyChanges` (true only while entries are closed and the pool has none) or the row is dropped:
 * then it is applied. A voided row keeps its stored teams.
 */
function syncedFields(g: MappedBowlGame, stored: Stored, nowIso: string, applyChanges: boolean): SyncedFields {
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
  // A reply with no score for a game that has one is a broken reply, not news: the final result stays
  // whole, and a game still being played keeps its running score.
  const scoreless = !g.canceled && (g.home_score === null || g.away_score === null)
  if (scoreless && (stored.scored === 'final' || (stored.scored === 'running' && g.status === 'in_progress'))) {
    delete out.home_score
    delete out.away_score
    if (stored.scored === 'final') {
      delete out.status
      delete out.period
      delete out.clock
    }
  }
  if (g.odds_details !== null) out.odds_details = g.odds_details
  if (g.odds_provider !== null) out.odds_provider = g.odds_provider

  // A side conflicts when a stored team would be replaced by a different team or by TBD.
  const conflicts = (s: TeamSnap | null, m: TeamSnap | null) => s !== null && s.id !== m?.id
  const conflict = conflicts(stored.home, g.home_team) || conflicts(stored.away, g.away_team)
  // Applied as ESPN has it: a change of sides alone (no pick changes meaning), or any change while no
  // entry exists. A cancellation is never applied here, so a canceled game's teams follow the old rule.
  // A dropped row has no picks that count, so it takes ESPN's teams too.
  const dropped = !stored.included
  const applyTeams = conflict && !g.canceled && (sidesOnly(stored, g) || applyChanges || dropped)
  const teamsChanged = conflict && !applyTeams

  if (applyTeams) {
    out.home_team = g.home_team ? toJson(g.home_team) : null
    out.away_team = g.away_team ? toJson(g.away_team) : null
  } else if (!teamsChanged) {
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
  // Nothing waits on a dropped game (no pick counts, a cancellation needs no decision), and a voided
  // game is settled: its teams stay as stored and nothing is held.
  if (dropped || stored.voided) out.pending_change = null
  if (stored.voided) {
    delete out.home_team
    delete out.away_team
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

/**
 * Bowls the pool counts that ESPN's list no longer has. ESPN does this without marking a game
 * canceled: the 2026 Celebration Bowl was listed with the FBS bowls while its teams were TBD, then
 * left that list once two FCS teams were named. Left alone, such a row stays on the sheet with
 * nobody to pick and keeps setting the lock time, so it is held for the commissioner like a
 * cancellation (drop it before the lock, void it after). The next sync that lists the game again
 * clears it. Nothing is said for a dropped, voided or finished bowl, or for a playoff game. A reply
 * listing fewer than half of the pool's ESPN games is treated as a broken reply: nothing is held.
 */
function unlistedBowls(
  existing: BowlGameRow[],
  mapped: MappedBowlGame[],
  nowIso: string,
): Array<{ row: BowlGameRow; pending: PendingChange }> {
  const listed = new Set(mapped.map(g => g.espn_event_id))
  const attached = existing.filter(r => r.espn_event_id !== null)
  const stillListed = attached.filter(r => listed.has(r.espn_event_id!)).length
  if (stillListed * 2 < attached.length) return []
  return attached
    .filter(r => r.round === 'bowl' && r.included && !r.voided && r.status !== 'final' && !listed.has(r.espn_event_id!))
    .map(row => {
      const stored = asPending(row.pending_change)
      const detected_at = stored?.kind === 'canceled' && stored.unlisted ? stored.detected_at : nowIso
      return { row, pending: { kind: 'canceled', unlisted: true, detected_at } }
    })
}

// ---- the planner ----

/**
 * What one sync writes. `entryCount` is how many entries the pool has (the caller counts them,
 * the same count the settings route uses): it decides whether a team change is applied or held,
 * and with `entries_open`, whether a newly listed bowl joins the sheet.
 */
export function planSync(
  pool: BowlPoolRow,
  existing: BowlGameRow[],
  mapped: MappedBowlGame[],
  now: Date,
  entryCount: number,
): SyncPlan {
  const nowIso = now.toISOString()
  // A bowl added while people can enter, or after anyone has, would change a sheet already in use
  // (and with a TBD team nobody could finish it): it comes in dropped for the commissioner to add.
  const includeNewBowls = !pool.entries_open && entryCount === 0
  // The same condition applies a changed team directly: nobody can hold a pick on it.
  const applyChanges = includeNewBowls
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

  // The teams overrule the match (spec §12.4). A playoff row holding a game whose named teams belong
  // to another row gives the game up, with entries in or not. The row those teams belong to gives up
  // its own game too when that game names no team (a match no team backs); a row whose game names a
  // team keeps it. Every game given up is matched again by the loop below like any unmatched playoff
  // game, so a moved game is never judged against the wrong row's stored teams. A bowl is never
  // involved, and the championship never moves (its slot is always F).
  const listed = new Map(mapped.map(g => [g.espn_event_id, g]))
  const gaveUp = new Set<string>() // ids of rows that give their game up
  for (const row of existing) {
    const g = row.bracket_slot && row.espn_event_id ? listed.get(row.espn_event_id) : undefined
    if (!g || g.round === 'bowl') continue
    const want = slotForEvent(g.round, teamIdsOf(g), seeds)
    if (!want || want === row.bracket_slot) continue
    gaveUp.add(row.id)
    const target = slotRows.get(want)
    const h = target?.espn_event_id ? listed.get(target.espn_event_id) : undefined
    if (target && h && h.round !== 'bowl' && !h.home_team && !h.away_team) gaveUp.add(target.id)
  }

  for (const g of mapped) {
    const row = byEvent.get(g.espn_event_id)
    if (row && !gaveUp.has(row.id)) {
      updates.push({ id: row.id, patch: syncedFields(g, storedOf(row), nowIso, applyChanges) })
      continue
    }
    if (g.round === 'bowl') {
      inserts.push({
        bowl_pool_id: pool.id,
        round: 'bowl',
        included: includeNewBowls,
        espn_event_id: g.espn_event_id,
        ...syncedFields(g, NOTHING_STORED, nowIso, applyChanges),
      })
      continue
    }
    const slot = slotForEvent(g.round, teamIdsOf(g), seeds)
    if (!slot || attached.has(slot)) continue
    const pending = slotInserts.get(slot)
    if (pending) {
      Object.assign(pending, { espn_event_id: g.espn_event_id, ...syncedFields(g, NOTHING_STORED, nowIso, applyChanges) })
      attached.add(slot)
    } else {
      const slotRow = slotRows.get(slot)
      // A row that gave its game up counts as unmatched. What it held belonged to another game, so the
      // arriving game is worked out against no stored teams and no stored held change (nothing is held
      // as a team change), over the row let go of its old game, in one update.
      const freed = slotRow !== undefined && gaveUp.has(slotRow.id)
      if (slotRow && (slotRow.espn_event_id === null || freed)) {
        const stored = freed ? { ...storedOf(slotRow), home: null, away: null, pending: null, scored: null } : storedOf(slotRow)
        updates.push({
          id: slotRow.id,
          patch: {
            ...(freed ? detachedSlotPatch(roundOf(slot)) : {}),
            espn_event_id: g.espn_event_id,
            ...syncedFields(g, stored, nowIso, applyChanges),
          },
        })
        attached.add(slot)
      }
    }
  }
  // A row that gave its game up and received none is let go of its ESPN event.
  for (const row of existing) {
    const slot = row.bracket_slot as Slot
    if (gaveUp.has(row.id) && !attached.has(slot)) updates.push({ id: row.id, patch: detachedSlotPatch(roundOf(slot)) })
  }
  for (const { row, pending } of unlistedBowls(existing, mapped, nowIso)) {
    updates.push({ id: row.id, patch: { pending_change: toJson(pending) } })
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
  // Once the lock time has passed it never moves (voiding the first game must not reopen the pool).
  const lockPassed = pool.lock_at !== null && now.getTime() >= Date.parse(pool.lock_at)
  const lockAt = pool.lock_at_override || unchanged || lockPassed ? null : earliest

  return { inserts: fullInserts, updates, seeds: seedsOut, lockAt }
}
