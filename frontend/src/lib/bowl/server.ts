/**
 * Bowl Buster server helpers. Server-only (route handlers, server components).
 *
 * bowl_games / bowl_entrants / bowl_entries / bowl_picks have no RLS policies by
 * design: only the service-role client reads or writes them, and every caller
 * authorizes first (requireBowlCommissioner in the route).
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/types/database'
import { createClient as createSessionClient } from '@/lib/supabase/server'
import { checkSuperAdmin, checkOrgAdmin, checkPoolCommissioner } from '@/lib/permissions'
import { fetchPostseason, mapBowlEvent, type MappedBowlGame } from './espn'
import { planSync, type BowlPoolRow } from './sync'

type Admin = SupabaseClient<Database>

/** A claim younger than this means another request is already syncing. */
const CLAIM_TTL_MS = 60_000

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

    const { data: existing, error: loadErr } = await admin.from('bowl_games').select('*').eq('bowl_pool_id', bowlPoolId)
    if (loadErr) throw new Error(errorMessage(loadErr))
    const plan = planSync(pool, existing ?? [], mapped, now)

    if (plan.inserts.length > 0) {
      const { error } = await admin.from('bowl_games').insert(plan.inserts, { defaultToNull: false })
      if (error) throw new Error(errorMessage(error))
    }
    for (const u of plan.updates) {
      const { error } = await admin.from('bowl_games').update(u.patch).eq('id', u.id)
      if (error) throw new Error(errorMessage(error))
    }

    const poolPatch: Database['public']['Tables']['bowl_pools']['Update'] = {
      last_synced_at: now.toISOString(),
      last_sync_error: null,
    }
    if (plan.seeds) poolPatch.playoff_seeds = plan.seeds as unknown as Json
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
 * Claim the sync, then run it. Resolves false without calling ESPN when another request
 * holds the claim, so a burst of page hits makes one ESPN call. Never throws.
 */
export async function lazySyncBowlPool(admin: Admin, bowlPoolId: string, deps: SyncDeps = {}): Promise<boolean> {
  try {
    const now = deps.now ?? new Date()
    const cutoff = new Date(now.getTime() - CLAIM_TTL_MS).toISOString()
    const { data: claimed, error: claimErr } = await admin
      .from('bowl_pools')
      .update({ sync_claimed_at: now.toISOString() })
      .eq('id', bowlPoolId)
      .or(`sync_claimed_at.is.null,sync_claimed_at.lt.${cutoff}`)
      .select('id')
      .maybeSingle()
    if (claimErr) {
      console.error('[bowl/sync]', errorMessage(claimErr))
      return false
    }
    if (!claimed) return false
    await syncBowlPool(admin, bowlPoolId, deps)
    return true
  } catch (e) {
    console.error('[bowl/sync]', errorMessage(e))
    return false
  }
}
