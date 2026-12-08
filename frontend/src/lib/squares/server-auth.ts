/**
 * Commissioner check for squares API routes. Server only.
 */
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { checkSuperAdmin, checkOrgAdmin, checkPoolCommissioner } from '@/lib/permissions'

type ServerClient = Awaited<ReturnType<typeof createClient>>

export interface SquaresCommissionerContext {
  supabase: ServerClient
  sqPool: { id: string; pool_id: string; event_type: string | null; mode: string | null }
  pool: { id: string; org_id: string; status: string }
}

/**
 * Resolve a squares pool and confirm the signed-in user may manage it
 * (approved pool commissioner, org admin or super admin). Returns either the
 * context or the error response to send.
 */
export async function requireSquaresCommissioner(
  sqPoolId: string
): Promise<SquaresCommissionerContext | NextResponse> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: sqPool } = await supabase
    .from('sq_pools')
    .select('id, pool_id, event_type, mode')
    .eq('id', sqPoolId)
    .maybeSingle()
  if (!sqPool) return NextResponse.json({ error: 'Pool not found' }, { status: 404 })

  const { data: pool } = await supabase
    .from('pools')
    .select('id, org_id, status')
    .eq('id', sqPool.pool_id)
    .maybeSingle()
  if (!pool) return NextResponse.json({ error: 'Pool not found' }, { status: 404 })

  const [{ data: profile }, { data: orgMembership }, { data: poolMembership }] = await Promise.all([
    supabase.from('profiles').select('is_super_admin').eq('id', user.id).maybeSingle(),
    supabase.from('org_memberships').select('role').eq('org_id', pool.org_id).eq('user_id', user.id).maybeSingle(),
    supabase.from('pool_memberships').select('role, status').eq('pool_id', pool.id).eq('user_id', user.id).maybeSingle(),
  ])

  const isOrgAdmin = checkOrgAdmin(orgMembership, checkSuperAdmin(profile))
  if (!checkPoolCommissioner(poolMembership, isOrgAdmin)) {
    return NextResponse.json({ error: 'Only commissioners can manage this pool' }, { status: 403 })
  }

  return { supabase, sqPool, pool }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}
