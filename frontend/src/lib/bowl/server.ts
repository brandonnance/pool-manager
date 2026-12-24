/**
 * Bowl Buster server helpers. Server-only (route handlers, server components).
 *
 * - The commissioner check (`requireBowlCommissioner`) the commissioner routes run first.
 * - The ESPN sync: `syncBowlPool` for the commissioner's sync route, `lazySyncBowlPool` for the
 *   background refresh pages start with `after()` (`refreshBowlPoolInBackground`, `background-sync.ts`).
 *   Both the background refresh and the Sync button take the pool's sync claim first (`claimBowlSync`).
 * - The public side: the sheet by slug (`getPublicPool`, `getSheet`), saving an entry
 *   (`submitEntry`, then its confirmation email), and the private link (`getEntrantByToken`).
 *
 * bowl_games / bowl_entrants / bowl_entries / bowl_picks have no RLS policies by design: only the
 * service-role client reads or writes them. Each caller authorizes first in its own way: the
 * commissioner routes with `requireBowlCommissioner`; the public sheet and submit by the pool's
 * public slug, returning nothing about anyone's entries but the count; the private link by the
 * entrant's token, returning only that entrant's own entries.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/types/database'
import { createClient as createSessionClient } from '@/lib/supabase/server'
import { checkSuperAdmin, checkOrgAdmin, checkPoolCommissioner } from '@/lib/permissions'
import { fetchPostseason, mapBowlEvent, type MappedBowlGame } from './espn'
import { asSeeds, changesRow, countedScoreGames, detachedSlotPatch, planSync, type BowlPoolRow } from './sync'
import { SLOTS, roundOf, seedsComplete, type Slot, type SlotPicks } from './bracket'
import { buildConfirmationInput } from './emails'
import { sendConfirmation } from './send'
import {
  beforeLock, buildSheet, entryState, missingPicks, validateSubmission,
  type EntryState, type NormalizedEntry, type Sheet, type SheetGame, type SubmissionError, type SubmissionInput,
} from './entry-rules'
import { entryCountOrSome } from './settings'
import { poolOver } from './scoring'
import { SITE_TIMEZONE } from '@/lib/display-time'
import { labelPicks, type LabelledPick } from './submit-view'

export type Admin = SupabaseClient<Database>
type Tables = Database['public']['Tables']

/** A claim younger than this means another request is already syncing. */
const CLAIM_TTL_MS = 60_000

/** The commissioner's Sync button waits only this long for another sync's claim. */
export const MANUAL_SYNC_CLAIM_TTL_MS = 15_000
export const SYNC_BUSY_ERROR = 'ESPN is already being checked. Try again in a few seconds.'

export type BowlCommissionerCheck =
  | { ok: true; userId: string; bowlPool: BowlPoolRow; pool: { id: string; org_id: string; name: string; status: string } }
  | { ok: false; status: number; error: string }

export async function requireBowlCommissioner(admin: Admin, bowlPoolId: string): Promise<BowlCommissionerCheck> {
  const session = await createSessionClient()
  const { data: { user } } = await session.auth.getUser()
  if (!user) return { ok: false, status: 401, error: 'Unauthorized' }

  const { data: bowlPool } = await admin.from('bowl_pools').select('*').eq('id', bowlPoolId).single()
  if (!bowlPool) return { ok: false, status: 404, error: 'Pool not found' }
  const { data: pool } = await admin.from('pools').select('id, org_id, name, status').eq('id', bowlPool.pool_id).single()
  if (!pool) return { ok: false, status: 404, error: 'Pool not found' }

  const [{ data: profile }, { data: orgMembership }, { data: poolMembership }] = await Promise.all([
    session.from('profiles').select('is_super_admin').eq('id', user.id).single(),
    session.from('org_memberships').select('role').eq('org_id', pool.org_id).eq('user_id', user.id).maybeSingle(),
    session.from('pool_memberships').select('role, status').eq('pool_id', pool.id).eq('user_id', user.id).maybeSingle(),
  ])
  const isSuperAdmin = checkSuperAdmin(profile)
  const isOrgAdmin = checkOrgAdmin(orgMembership, isSuperAdmin)
  if (!checkPoolCommissioner(poolMembership, isOrgAdmin)) {
    return { ok: false, status: 403, error: 'Commissioner access required' }
  }
  return { ok: true, userId: user.id, bowlPool, pool }
}

interface SyncDeps {
  fetch?: typeof fetchPostseason
  now?: Date
  /** How old a claim must be to be taken over (default CLAIM_TTL_MS). */
  claimTtlMs?: number
}

/** Message from an Error or from a Supabase `{ message }` error object (which is not an Error). */
export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'object' && e !== null && 'message' in e && typeof e.message === 'string' && e.message) return e.message
  return 'Unknown error'
}

/** Record a failure on the pool. This is the only write a failed sync makes; it must not throw. */
async function recordError(admin: Admin, bowlPoolId: string, message: string): Promise<void> {
  try {
    const { error } = await admin.from('bowl_pools').update({ last_sync_error: message }).eq('id', bowlPoolId)
    if (error) console.error('[bowl/sync] could not record error:', errorMessage(error))
  } catch (e) {
    console.error('[bowl/sync] could not record error:', errorMessage(e))
  }
}

/**
 * Refresh one pool from ESPN. Nothing is written until the fetch has produced games;
 * an ESPN failure or empty response only records the error. Never throws.
 */
export async function syncBowlPool(
  admin: Admin,
  bowlPoolId: string,
  deps: SyncDeps = {},
): Promise<{ ok: true; games: number; pending: number } | { ok: false; error: string }> {
  try {
    const now = deps.now ?? new Date()
    const { data: pool } = await admin.from('bowl_pools').select('*').eq('id', bowlPoolId).single()
    if (!pool) return { ok: false, error: 'Pool not found' }

    let events: unknown[]
    try {
      events = (await (deps.fetch ?? fetchPostseason)(pool.season_year)).events
    } catch (e) {
      const error = errorMessage(e)
      await recordError(admin, bowlPoolId, error)
      return { ok: false, error }
    }
    const mapped = events.map(mapBowlEvent).filter((g): g is MappedBowlGame => g !== null)
    if (mapped.length === 0) {
      const error = `ESPN returned no ${pool.season_year} postseason games`
      await recordError(admin, bowlPoolId, error)
      return { ok: false, error }
    }

    const [{ data: existing, error: loadErr }, { count, error: countErr }] = await Promise.all([
      admin.from('bowl_games').select('*').eq('bowl_pool_id', bowlPoolId),
      admin.from('bowl_entries').select('id', { count: 'exact', head: true }).eq('bowl_pool_id', bowlPoolId),
    ])
    if (loadErr) throw new Error(errorMessage(loadErr))
    // The entry count decides whether a team change is applied or held: no count, no sync;
    // a count that comes back null is unknown and read as having entries.
    if (countErr) throw new Error(errorMessage(countErr))
    // A reply about other games must not pass for "nothing new", nor add its games to the pool.
    const listed = new Set(mapped.map(g => g.espn_event_id))
    const linked = (existing ?? []).filter(r => r.espn_event_id)
    if (linked.length > 0 && !linked.some(r => listed.has(r.espn_event_id!))) {
      const error = "ESPN listed none of the pool's games"
      await recordError(admin, bowlPoolId, error)
      return { ok: false, error }
    }
    const plan = planSync(pool, existing ?? [], mapped, now, entryCountOrSome(count))

    if (plan.inserts.length > 0) {
      const { error } = await admin.from('bowl_games').insert(plan.inserts, { defaultToNull: false })
      if (error) throw new Error(errorMessage(error))
    }
    // A playoff game the plan moves to another row (the teams overrule the match, spec §12.4) must
    // leave its old row before the new row takes it: (bowl_pool_id, espn_event_id) is unique and
    // checked on every statement, and for a swap no order of the updates below would do. So every
    // row whose update changes the ESPN game it holds lets go of it first, completely: the whole
    // detached patch, not just the event id, so a sync that stops partway leaves a row the next sync
    // matches as unmatched, never one still carrying the teams of a game it no longer holds. The
    // row's own update below writes over it. A sync that moves nothing writes nothing here.
    const rowById = new Map((existing ?? []).map(r => [r.id, r]))
    for (const u of plan.updates) {
      const row = rowById.get(u.id)
      if (!row?.bracket_slot || !row.espn_event_id) continue
      if (u.patch.espn_event_id === undefined || u.patch.espn_event_id === row.espn_event_id) continue
      const { error } = await admin.from('bowl_games').update(detachedSlotPatch(roundOf(row.bracket_slot as Slot))).eq('id', u.id)
      if (error) throw new Error(errorMessage(error))
    }
    // Only the rows ESPN changed, each written whole (a row let go above is one of them: its event changed).
    for (const u of plan.updates) {
      const row = rowById.get(u.id)
      if (row && !changesRow(row, u.patch)) continue
      const { error } = await admin.from('bowl_games').update(u.patch).eq('id', u.id)
      if (error) throw new Error(errorMessage(error))
    }

    // Seeds follow ESPN only until the commissioner confirms them. The check rides on the update
    // itself, so a confirmation that lands while this sync runs is never overwritten.
    if (plan.seeds) {
      const { error: seedsErr } = await admin
        .from('bowl_pools')
        .update({ playoff_seeds: plan.seeds as unknown as Json })
        .eq('id', bowlPoolId)
        .eq('seeds_confirmed', false)
      if (seedsErr) throw new Error(errorMessage(seedsErr))
    }

    const poolPatch: Database['public']['Tables']['bowl_pools']['Update'] = {
      last_synced_at: now.toISOString(),
      last_sync_error: null,
    }
    if (plan.lockAt) poolPatch.lock_at = plan.lockAt
    const { error: poolErr } = await admin.from('bowl_pools').update(poolPatch).eq('id', bowlPoolId)
    if (poolErr) throw new Error(errorMessage(poolErr))

    const patched = new Map(plan.updates.map(u => [u.id, u.patch]))
    const pending =
      (existing ?? []).filter(r => (patched.has(r.id) ? patched.get(r.id)!.pending_change : r.pending_change)).length +
      plan.inserts.filter(i => i.pending_change).length
    return { ok: true, games: (existing?.length ?? 0) + plan.inserts.length, pending }
  } catch (e) {
    const error = errorMessage(e)
    console.error('[bowl/sync]', error)
    await recordError(admin, bowlPoolId, error)
    return { ok: false, error }
  }
}

/**
 * Take the pool's sync claim when it is free or older than `claimTtlMs`. One conditional update, so
 * of two requests racing for it only one gets 'claimed'. 'error' when the claim could not be written.
 * Never throws.
 */
export async function claimBowlSync(
  admin: Admin,
  bowlPoolId: string,
  now: Date,
  claimTtlMs: number = CLAIM_TTL_MS,
): Promise<'claimed' | 'busy' | 'error'> {
  try {
    const cutoff = new Date(now.getTime() - claimTtlMs).toISOString()
    const { data: claimed, error } = await admin
      .from('bowl_pools')
      .update({ sync_claimed_at: now.toISOString() })
      .eq('id', bowlPoolId)
      .or(`sync_claimed_at.is.null,sync_claimed_at.lt.${cutoff}`)
      .select('id')
      .maybeSingle()
    if (error) {
      console.error('[bowl/sync]', errorMessage(error))
      return 'error'
    }
    return claimed ? 'claimed' : 'busy'
  } catch (e) {
    console.error('[bowl/sync]', errorMessage(e))
    return 'error'
  }
}

/**
 * Claim the sync, then run it. Resolves false without calling ESPN when another request
 * holds the claim, so a burst of page hits makes one ESPN call. Never throws.
 */
export async function lazySyncBowlPool(admin: Admin, bowlPoolId: string, deps: SyncDeps = {}): Promise<boolean> {
  try {
    if ((await claimBowlSync(admin, bowlPoolId, deps.now ?? new Date(), deps.claimTtlMs)) !== 'claimed') return false
    await syncBowlPool(admin, bowlPoolId, deps)
    return true
  } catch (e) {
    console.error('[bowl/sync]', errorMessage(e))
    return false
  }
}

/** `poolOver` for the pool's counted games: every one voided or final with a result, the championship among them. false when the read fails. */
export async function isBowlPoolOver(admin: Admin, bowlPoolId: string): Promise<boolean> {
  const { data, error } = await admin
    .from('bowl_games')
    .select('id, round, status, voided, included, home_team, away_team, home_score, away_score')
    .eq('bowl_pool_id', bowlPoolId)
  if (error || !data) return false
  return poolOver(countedScoreGames(data))
}

// ---- Public entry sheet and submission ----

/** A pool by its public slug. Archived pools stay reachable by direct link, so archived_at is not checked. */
export async function getPublicPool(
  admin: Admin,
  slug: string,
): Promise<{ bowlPool: BowlPoolRow; pool: { id: string; name: string; status: string } } | null> {
  const { data: bowlPool, error } = await admin.from('bowl_pools').select('*').eq('public_slug', slug).maybeSingle()
  if (error) throw new Error(errorMessage(error))
  if (!bowlPool) return null
  const { data: pool, error: poolErr } = await admin.from('pools').select('id, name, status').eq('id', bowlPool.pool_id).maybeSingle()
  if (poolErr) throw new Error(errorMessage(poolErr))
  if (!pool) return null
  return { bowlPool, pool }
}

/** `sheet` is null until the pool has complete seeds and a lock time; it is always present when `state` is 'open'. */
export async function getSheet(
  admin: Admin,
  slug: string,
  now: Date = new Date(),
): Promise<{ state: EntryState; bowlPool: BowlPoolRow; poolName: string; entryCount: number; sheet: Sheet | null; poolStatus: string } | null> {
  const found = await getPublicPool(admin, slug)
  if (!found) return null
  const { bowlPool, pool } = found

  const { data: games, error: gamesErr } = await admin.from('bowl_games').select('*').eq('bowl_pool_id', bowlPool.id)
  if (gamesErr) throw new Error(errorMessage(gamesErr))
  const { count, error: countErr } = await admin
    .from('bowl_entries')
    .select('id', { count: 'exact', head: true })
    .eq('bowl_pool_id', bowlPool.id)
  if (countErr) throw new Error(errorMessage(countErr))
  const entryCount = count ?? 0

  const state = entryState(bowlPool, pool.status, now)
  const slotsPresent = SLOTS.every(slot => (games ?? []).some(g => g.bracket_slot === slot))
  const ready = seedsComplete(asSeeds(bowlPool.playoff_seeds)) && !!bowlPool.lock_at && slotsPresent
  const sheet = ready ? buildSheet(bowlPool, pool.name, games ?? [], entryCount) : null
  return { state, bowlPool, poolName: pool.name, entryCount, sheet, poolStatus: pool.status }
}

export type SubmitErrorCode = 'not_found' | 'not_open' | 'locked' | 'entry_name_taken' | 'entry_cap' | 'entrant_disabled'

export type SubmitResult =
  | { ok: true; entrantId: string; entryId: string; isNewEntrant: boolean; entryName: string; emailed: boolean }   // token deliberately absent; `emailed` is whether the confirmation went out
  | { ok: false; status: 400; errors: SubmissionError[] }
  | { ok: false; status: 404 | 409; code: SubmitErrorCode; message: string }

type Refusal = Extract<SubmitResult, { code: SubmitErrorCode }>

const REFUSAL_CODES: SubmitErrorCode[] = ['not_found', 'not_open', 'locked', 'entry_name_taken', 'entry_cap', 'entrant_disabled']

/** The refusal for a code, with the player-facing message. */
export function refusal(code: SubmitErrorCode, maxEntriesPerEmail = 1): Refusal {
  switch (code) {
    case 'not_found': return { ok: false, status: 404, code, message: 'Pool not found.' }
    case 'not_open': return { ok: false, status: 409, code, message: "Entries aren't open right now." }
    case 'locked': return { ok: false, status: 409, code, message: 'Entries are closed. The first game has kicked off.' }
    case 'entry_name_taken': return { ok: false, status: 409, code, message: 'That entry name is taken. Pick another.' }
    case 'entry_cap': return { ok: false, status: 409, code, message: `This email has reached the limit of ${maxEntriesPerEmail} entries.` }
    case 'entrant_disabled': return { ok: false, status: 409, code, message: "This email can't add entries. Ask the commissioner." }
  }
}

/** Map a raised bowl_submit_entry message to a refusal. Null for anything else: that is a real failure, not a refusal. */
export function mapSubmitError(message: string, maxEntriesPerEmail: number): Refusal | null {
  const code = REFUSAL_CODES.find(c => new RegExp(`(^|[^a-z_])${c}($|[^a-z_])`).test(message))
  return code ? refusal(code, maxEntriesPerEmail) : null
}

/**
 * Validate and save one entry. Reads the games fresh and validates against them; the picks sent
 * to the database come from the normalized entry, never from the request. Throws on unexpected
 * database errors (the route turns that into a 500).
 */
export async function submitEntry(admin: Admin, slug: string, input: SubmissionInput, now: Date = new Date()): Promise<SubmitResult> {
  const found = await getSheet(admin, slug, now)
  if (!found) return refusal('not_found')
  if (found.state === 'not_open') return refusal('not_open')
  if (found.state === 'locked') return refusal('locked')
  if (!found.sheet) return refusal('not_open')

  const checked = validateSubmission(input, found.sheet)
  if (!checked.ok) return { ok: false, status: 400, errors: checked.errors }
  const entry: NormalizedEntry = checked.value

  const { data, error } = await admin.rpc('bowl_submit_entry', {
    p_bowl_pool_id: found.bowlPool.id,
    p_email: entry.email,
    p_name: entry.name,
    p_entry_name: entry.entryName,
    p_tiebreaker: entry.tiebreaker,
    p_picks: entry.picks.map(p => ({ game_id: p.gameId, team_id: p.teamId })),
  })
  if (error) {
    const mapped = mapSubmitError(errorMessage(error), found.bowlPool.max_entries_per_email)
    if (mapped) return mapped
    throw new Error(errorMessage(error))
  }

  const row = data as { entrant_id?: unknown; entry_id?: unknown; is_new_entrant?: unknown } | null
  if (!row || typeof row.entrant_id !== 'string' || typeof row.entry_id !== 'string') {
    throw new Error('bowl_submit_entry returned an unexpected result')
  }
  // The entry is saved. Nothing about the email may turn that into an error.
  let emailed = false
  try {
    emailed = await sendConfirmation(
      admin,
      row.entrant_id,
      buildConfirmationInput({ sheet: found.sheet, entryName: entry.entryName, tiebreaker: entry.tiebreaker, picks: entry.picks }),
      found.bowlPool.public_slug,
    )
  } catch (e) {
    console.error('[bowl/email]', row.entrant_id, errorMessage(e))
  }
  return {
    ok: true,
    entrantId: row.entrant_id,
    entryId: row.entry_id,
    isNewEntrant: row.is_new_entrant === true,
    entryName: entry.entryName,
    emailed,
  }
}

// ---- The private link: one entrant's own entries ----

/** The database makes tokens as encode(gen_random_bytes(24), 'hex'). */
const ENTRANT_TOKEN_RE = /^[a-f0-9]{48}$/

/** Whether a private-link token is well formed. Checked before any query sees it. */
export const isEntrantToken = (token: string): boolean => ENTRANT_TOKEN_RE.test(token)

/** Rows the database API returns per request. */
const PICK_PAGE = 1000

/** last_seen_at is stamped at most this often per entrant (as Desperation does). */
const SEEN_STAMP_MS = 10 * 60_000

export interface EntrantView {
  entrant: { id: string; name: string; email: string }
  poolName: string; seasonYear: number
  /** The pool's id and last ESPN sync, for `refreshBowlPoolInBackground`. */
  pool: Pick<BowlPoolRow, 'id' | 'last_synced_at'>
  state: EntryState
  /** Before the lock, with the pool open: a re-pick can be saved, and a whole edit when allowEdits. */
  beforeLock: boolean
  allowEdits: boolean
  /** The sheet whenever it can be built and beforeLock is true (also while entries are closed); else null. The entries are listed in every state. */
  sheet: Sheet | null
  entries: Array<{
    id: string; entryName: string; tiebreaker: number; submittedAt: string
    picks: LabelledPick[]; champion: string
    /** The entry's picks as stored, split by kind. */
    saved: { bowlPicks: Record<string, string>; bracket: SlotPicks }
    /** Games the entry owes a pick (`missingPicks`); [] when beforeLock is false. */
    needsPick: SheetGame[]
  }>
}

export type SavedEntryRow = Pick<Tables['bowl_entries']['Row'], 'id' | 'entry_name' | 'tiebreaker' | 'submitted_at'>
export type SavedPickRow = Pick<Tables['bowl_picks']['Row'], 'entry_id' | 'game_id' | 'team_id'>

/**
 * Saved entries as the private link lists them, each with its pick list and champion from the
 * done screen's labeller. A pick for a game no longer on the sheet is left out; with no sheet
 * (the pool's games or seeds aren't set), entries are listed without picks. Pure.
 */
export function entrantEntries(entries: SavedEntryRow[], picks: SavedPickRow[], sheet: Sheet | null, beforeLock: boolean): EntrantView['entries'] {
  const byEntry = new Map<string, SavedPickRow[]>()
  for (const p of picks) {
    const own = byEntry.get(p.entry_id)
    if (own) own.push(p)
    else byEntry.set(p.entry_id, [p])
  }
  const slotOf = new Map<string, Slot | null>(sheet?.playoff.map(g => [g.id, g.slot]) ?? [])

  return entries.map(e => {
    let listed: { picks: LabelledPick[]; champion: string } = { picks: [], champion: '' }
    const bowlPicks: Record<string, string> = {}
    const bracket: SlotPicks = {}
    if (sheet) {
      for (const p of byEntry.get(e.id) ?? []) {
        const slot = slotOf.get(p.game_id)
        if (slot) bracket[slot] = p.team_id
        else bowlPicks[p.game_id] = p.team_id
      }
      // A playoff game's date, said on the server: the Eastern one
      listed = labelPicks(sheet, { bowlPicks, bracket }, SITE_TIMEZONE)
    }
    return {
      id: e.id, entryName: e.entry_name, tiebreaker: e.tiebreaker, submittedAt: e.submitted_at, ...listed,
      saved: { bowlPicks, bracket },
      needsPick: sheet && beforeLock ? missingPicks(sheet, bowlPicks) : [],
    }
  })
}

/**
 * The person a private link belongs to, with that person's own entries and nothing about anyone
 * else's. null for a malformed token, an unknown token, a disabled entrant, or a token from a
 * different pool than `slug`. Never logs the token.
 */
export async function getEntrantByToken(admin: Admin, slug: string, token: string, now: Date = new Date()): Promise<EntrantView | null> {
  if (!isEntrantToken(token)) return null

  const { data: entrant, error: entrantErr } = await admin
    .from('bowl_entrants')
    .select('id, name, email, bowl_pool_id')
    .eq('access_token', token)
    .eq('active', true)
    .maybeSingle()
  if (entrantErr) throw new Error(errorMessage(entrantErr))
  if (!entrant) return null

  const found = await getSheet(admin, slug, now)
  if (!found || found.bowlPool.id !== entrant.bowl_pool_id) return null

  const { data: entries, error: entriesErr } = await admin
    .from('bowl_entries')
    .select('id, entry_name, tiebreaker, submitted_at')
    .eq('entrant_id', entrant.id)
    .eq('bowl_pool_id', entrant.bowl_pool_id)
    .order('submitted_at', { ascending: true })
  if (entriesErr) throw new Error(errorMessage(entriesErr))

  const picks: SavedPickRow[] = []
  if (entries && entries.length > 0) {
    // The API serves at most PICK_PAGE rows a request: read pages (in a fixed order, so none is
    // skipped or repeated) until one comes back short.
    for (let from = 0; ; from += PICK_PAGE) {
      const { data, error: picksErr } = await admin
        .from('bowl_picks')
        .select('entry_id, game_id, team_id')
        .in('entry_id', entries.map(e => e.id))
        .order('entry_id')
        .order('game_id')
        .range(from, from + PICK_PAGE - 1)
      if (picksErr) throw new Error(errorMessage(picksErr))
      picks.push(...(data ?? []))
      if ((data?.length ?? 0) < PICK_PAGE) break
    }
  }

  // Presence stamp for the commissioner, throttled. Awaited: the query builder only runs when awaited.
  const staleBefore = new Date(now.getTime() - SEEN_STAMP_MS).toISOString()
  const { error: seenErr } = await admin
    .from('bowl_entrants')
    .update({ last_seen_at: now.toISOString() })
    .eq('id', entrant.id)
    .or(`last_seen_at.is.null,last_seen_at.lt.${staleBefore}`)
  if (seenErr) console.error('[bowl/entrant]', entrant.id, 'could not stamp last_seen_at:', errorMessage(seenErr))

  const open = beforeLock(found.bowlPool, found.poolStatus, now)
  return {
    entrant: { id: entrant.id, name: entrant.name, email: entrant.email },
    poolName: found.poolName,
    seasonYear: found.bowlPool.season_year,
    pool: { id: found.bowlPool.id, last_synced_at: found.bowlPool.last_synced_at },
    state: found.state,
    beforeLock: open,
    allowEdits: found.bowlPool.allow_edits,
    sheet: open ? found.sheet : null,
    entries: entrantEntries(entries ?? [], picks, found.sheet, open),
  }
}
