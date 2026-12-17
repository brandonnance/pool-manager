import { playersNeedNoAccount } from '@/lib/pools/pool-people'
import { createAdminClient } from '@/lib/supabase/admin'
import { createAnonClient } from '@/lib/supabase/anon'

export interface Invite {
  poolName: string
  orgName: string | null
  /** To help run the pool, not to play in it: its players have no accounts */
  toRun: boolean
  /** What goes before the pool's name */
  lead: string
}

interface Checked { valid: boolean; error?: string; pool_id?: string; pool_name?: string; org_name?: string }

/**
 * What an invite link is for, as shown to anyone who has it. The pool's type is read with the service
 * role, only once the link is known to work: a signed-out visitor cannot read most pools.
 */
export async function loadInvite(token: string): Promise<{ invite: Invite } | { invite: null; error: string | null }> {
  const { data } = await createAnonClient().rpc('validate_join_link', { p_token: token })
  const checked = data as Checked | null
  if (!checked?.valid || !checked.pool_id || !checked.pool_name) return { invite: null, error: checked?.error ?? null }

  const { data: pool } = await createAdminClient().from('pools').select('type').eq('id', checked.pool_id).maybeSingle()
  const toRun = !!pool && playersNeedNoAccount(pool.type)
  return { invite: { poolName: checked.pool_name, orgName: checked.org_name ?? null, toRun, lead: toRun ? "You're invited to help run" : "You're invited to" } }
}
