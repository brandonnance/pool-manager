import { createAdminClient } from '@/lib/supabase/admin'
import { moveTargets, type MoveTarget } from '@/lib/pools/move-pool'

/** Server only, and the caller has checked for the super admin: this reads and writes past the row rules. */

const must = <T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> => {
  if (error || data === null || data === undefined) throw new Error(error?.message ?? 'nothing came back')
  return data
}

export interface PoolMove { from: { id: string; name: string }; targets: MoveTarget[] }

/** Where the pool can go and who runs it there; null for a pool that is not there. Throws when a list cannot be read. */
export async function getPoolMove(poolId: string, superAdminId: string): Promise<PoolMove | null> {
  const admin = createAdminClient()
  const pool = await admin.from('pools').select('id, org_id').eq('id', poolId).maybeSingle()
  if (pool.error) throw new Error(pool.error.message)
  if (!pool.data) return null

  const [orgs, admins, commissioners] = (await Promise.all([
    admin.from('organizations').select('id, name'),
    admin.from('org_memberships').select('org_id, user_id').eq('role', 'admin'),
    admin.from('pool_memberships').select('user_id').eq('pool_id', poolId).eq('role', 'commissioner').eq('status', 'approved'),
  ]).then(([a, b, c]) => [must(a), must(b), must(c)] as const))
  const ids = [...new Set([...admins, ...commissioners].map((m) => m.user_id))]
  const profiles = must(await admin.from('profiles').select('id, display_name').in('id', ids))

  const fromId = pool.data.org_id
  return {
    from: { id: fromId, name: orgs.find((o) => o.id === fromId)?.name ?? '' },
    targets: moveTargets({
      orgs, admins, commissioners: commissioners.map((c) => c.user_id),
      names: Object.fromEntries(profiles.map((p) => [p.id, p.display_name])),
    }, fromId, superAdminId),
  }
}

/**
 * Moves the pool. The people go first and the pool last, so a failure part way leaves it where it was and
 * trying again finishes the job. False when somebody moved it meanwhile.
 */
export async function movePool({ poolId, fromOrgId, toOrgId, keep, actor }: {
  poolId: string; fromOrgId: string; toOrgId: string
  /** Who stays on as a commissioner, out of those who would stop running it */
  keep: string[]
  actor: string
}): Promise<boolean> {
  const admin = createAdminClient()
  const acting = createAdminClient({ actor })

  // As the database does when someone joins a pool: they belong to its organization too. Never changes a role.
  const approved = must(await admin.from('pool_memberships').select('user_id').eq('pool_id', poolId).eq('status', 'approved'))
  const people = [...new Set([...approved.map((m) => m.user_id), ...keep])]
  if (people.length > 0) {
    const { error } = await admin.from('org_memberships')
      .upsert(people.map((user_id) => ({ org_id: toOrgId, user_id, role: 'member' })), { onConflict: 'org_id,user_id', ignoreDuplicates: true })
    if (error) throw new Error(error.message)
  }

  // One at a time, so the change history names each of them
  for (const user_id of keep) {
    const { error } = await acting.from('pool_memberships').upsert(
      { pool_id: poolId, user_id, role: 'commissioner', status: 'approved', approved_by: actor, approved_at: new Date().toISOString() },
      { onConflict: 'pool_id,user_id' },
    )
    if (error) throw new Error(error.message)
  }

  const moved = must(await acting.from('pools').update({ org_id: toOrgId }).eq('id', poolId).eq('org_id', fromOrgId).select('id'))
  return moved.length > 0
}
