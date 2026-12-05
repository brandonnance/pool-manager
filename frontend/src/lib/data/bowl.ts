import { createAdminClient } from '@/lib/supabase/admin'
import type { BowlGameRow, BowlPoolRow } from '@/lib/bowl/sync'

/**
 * Bowl Buster commissioner dashboard data. Uses the service-role client, so call it
 * ONLY after the page has established the viewer is a commissioner.
 */
export interface BowlDashboardData {
  bowlPool: BowlPoolRow
  poolStatus: string // pools.status
  games: BowlGameRow[] // ordered by kickoff_at, nulls last
  entryCount: number
  entrants: Array<{
    id: string; name: string; email: string; active: boolean; entryCount: number
    confirmation_sent_at: string | null; confirmation_error: string | null; created_at: string
  }>
}

function fail(what: string, error: { message?: string }): never {
  throw new Error(`Bowl Buster ${what}: ${error.message ?? 'database error'}`)
}

export async function getBowlData(poolId: string): Promise<BowlDashboardData | null> {
  const admin = createAdminClient()
  const { data: bowlPool, error: poolErr } = await admin.from('bowl_pools').select('*').eq('pool_id', poolId).maybeSingle()
  if (poolErr) fail('pool', poolErr)
  if (!bowlPool) return null

  const [poolRes, gamesRes, entrantsRes, entriesRes] = await Promise.all([
    admin.from('pools').select('status').eq('id', poolId).single(),
    admin.from('bowl_games').select('*').eq('bowl_pool_id', bowlPool.id).order('kickoff_at', { ascending: true, nullsFirst: false }),
    admin.from('bowl_entrants')
      .select('id, name, email, active, confirmation_sent_at, confirmation_error, created_at')
      .eq('bowl_pool_id', bowlPool.id)
      .order('created_at'),
    admin.from('bowl_entries').select('entrant_id').eq('bowl_pool_id', bowlPool.id),
  ])
  if (poolRes.error) fail('pool status', poolRes.error)
  if (gamesRes.error) fail('games', gamesRes.error)
  if (entrantsRes.error) fail('entrants', entrantsRes.error)
  if (entriesRes.error) fail('entries', entriesRes.error)

  const perEntrant = new Map<string, number>()
  for (const e of entriesRes.data ?? []) perEntrant.set(e.entrant_id, (perEntrant.get(e.entrant_id) ?? 0) + 1)

  return {
    bowlPool,
    poolStatus: poolRes.data.status,
    games: gamesRes.data ?? [],
    entryCount: entriesRes.data?.length ?? 0,
    entrants: (entrantsRes.data ?? []).map(e => ({ ...e, entryCount: perEntrant.get(e.id) ?? 0 })),
  }
}
