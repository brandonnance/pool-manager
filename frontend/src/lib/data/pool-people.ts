import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { poolPeople, type PoolPeople, type Viewer } from '@/lib/pools/pool-people'

/**
 * The people behind the "Who runs this pool" card, read as the signed-in commissioner. Null when a read
 * fails, so the card says so instead of showing a list with someone missing. Invite links are read for
 * an organization admin only.
 */
export async function getPoolPeople(
  supabase: SupabaseClient<Database>,
  pool: { id: string; org_id: string },
  viewer: Viewer,
): Promise<PoolPeople | null> {
  const [memberships, orgMembers, invites] = await Promise.all([
    supabase.from('pool_memberships').select('id, user_id, role, status').eq('pool_id', pool.id),
    supabase.from('org_memberships').select('user_id, role').eq('org_id', pool.org_id),
    viewer.isOrgAdmin
      ? supabase.from('join_links').select('id, token, expires_at, max_uses, uses').eq('pool_id', pool.id).order('created_at', { ascending: false })
      : { data: [], error: null },
  ])
  if (memberships.error || orgMembers.error || invites.error) return null

  const ids = [...new Set([...memberships.data, ...orgMembers.data].map((m) => m.user_id))]
  const profiles = await supabase.from('profiles').select('id, display_name, is_super_admin').in('id', ids)
  if (profiles.error) return null

  return poolPeople({ memberships: memberships.data, orgMembers: orgMembers.data, profiles: profiles.data, invites: invites.data }, viewer, new Date())
}
