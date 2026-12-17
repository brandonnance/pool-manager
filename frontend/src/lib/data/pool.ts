import { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

/**
 * Shared pool data fetching used by the pool detail page.
 * Fetches the base pool record and the count of people waiting for approval.
 */

export async function getPoolBaseData(
  supabase: SupabaseClient<Database>,
  poolId: string,
  userId: string
) {
  // Get pool with org info
  const { data: pool } = await supabase
    .from('pools')
    .select(`
      id,
      name,
      type,
      status,
      season_label,
      settings,
      visibility,
      archived_at,
      created_at,
      created_by,
      org_id,
      organizations (
        id,
        name
      )
    `)
    .eq('id', poolId)
    .single()

  if (!pool) return null

  // Get pending member count for commissioners
  const { count: pendingMemberCount } = await supabase
    .from('pool_memberships')
    .select('*', { count: 'exact', head: true })
    .eq('pool_id', poolId)
    .eq('status', 'pending')

  return {
    pool,
    pendingMemberCount: pendingMemberCount ?? 0,
  }
}
