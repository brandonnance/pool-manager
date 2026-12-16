/**
 * What each pool's status tag says in a list (dashboard, organization page). Two pool types stay
 * 'open' after people can no longer get in, so their own dates decide; every other type, and a pool
 * whose details can't be read, shows its stored status.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { bowlStatusTag } from '@/lib/bowl/entry-rules'
import { getJoinState } from '@/lib/desperation/server'

/** Props for PoolStatusTag. */
export interface PoolTag {
  status: string
  label?: string
}

export async function loadPoolTags(
  supabase: SupabaseClient<Database>,
  pools: Array<{ id: string; type: string; status: string }>,
  now: Date = new Date(),
): Promise<Map<string, PoolTag>> {
  const tags = new Map<string, PoolTag>(pools.map((p) => [p.id, { status: p.status }]))
  const statusOf = new Map(pools.map((p) => [p.id, p.status]))
  const bowlIds = pools.filter((p) => p.type === 'bowl_buster').map((p) => p.id)
  const openNdIds = pools.filter((p) => p.type === 'nfl_desperation' && p.status === 'open').map((p) => p.id)

  const [bowls, desperations] = await Promise.all([
    bowlIds.length > 0 ? supabase.from('bowl_pools').select('pool_id, entries_open, lock_at').in('pool_id', bowlIds) : null,
    openNdIds.length > 0 ? supabase.from('nd_pools').select('*').in('pool_id', openNdIds) : null,
  ])

  for (const b of bowls?.data ?? []) tags.set(b.pool_id, bowlStatusTag(b, statusOf.get(b.pool_id) ?? '', now))

  await Promise.all((desperations?.data ?? []).map(async (nd) => {
    const join = await getJoinState(supabase, nd, 'open', now)
    // Closed with the season under way: a schedule exists and week 1 can't be joined any more
    if (!join.open && join.weeks.length > 0 && join.joinWeek !== 1) tags.set(nd.pool_id, { status: 'locked' })
  }))

  return tags
}
