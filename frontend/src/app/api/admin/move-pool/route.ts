/**
 * @fileoverview Move a pool to another organization
 * @route GET /api/admin/move-pool?poolId=
 * @route POST /api/admin/move-pool
 * @auth Super admin
 *
 * GET: the organization the pool is in, and for each other one who would start and stop running the pool.
 *
 * @request_body (POST)
 * - poolId, toOrgId: string
 * - fromOrgId: string, where the screen said the pool is; 409 when it is not there any more
 * - keep: string[], user ids out of those who would stop running it, who stay on as commissioners
 *
 * What a move changes, and why the people go first, is in lib/data/move-pool.ts.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getPoolMove, movePool } from '@/lib/data/move-pool'
import { checkSuperAdmin } from '@/lib/permissions'

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const NO_POOL = 'This pool is not there any more.'

/** The super admin's id, or the refusal to send back. */
async function superAdmin(): Promise<string | NextResponse> {
  const session = await createClient()
  const { data: { user } } = await session.auth.getUser()
  if (!user) return reply({ error: 'Sign in again, then try once more.' }, 401)
  const { data: me } = await session.from('profiles').select('is_super_admin').eq('id', user.id).maybeSingle()
  return checkSuperAdmin(me) ? user.id : reply({ error: 'Only a super admin can do this.' }, 403)
}

export async function GET(request: NextRequest) {
  try {
    const me = await superAdmin()
    if (typeof me !== 'string') return me
    const poolId = request.nextUrl.searchParams.get('poolId')
    if (!isId(poolId)) return reply({ error: NO_POOL }, 400)
    const move = await getPoolMove(poolId, me)
    return move ? reply(move) : reply({ error: NO_POOL }, 404)
  } catch (error) {
    console.error('[admin/move-pool]', error instanceof Error ? error.message : 'the organizations could not be read')
    return reply({ error: 'The organizations could not be read just now. Try again.' }, 500)
  }
}

export async function POST(request: NextRequest) {
  try {
    const me = await superAdmin()
    if (typeof me !== 'string') return me

    const body = await request.json().catch(() => null)
    const { poolId, fromOrgId, toOrgId, keep } = body ?? {}
    if (!isId(poolId) || !isId(fromOrgId) || !isId(toOrgId) || !Array.isArray(keep) || !keep.every(isId)) {
      return reply({ error: 'Pick an organization to move it to.' }, 400)
    }

    const move = await getPoolMove(poolId, me)
    if (!move) return reply({ error: NO_POOL }, 404)
    const gone = () => reply({ error: 'This pool is in another organization now. Reload this page and look again.' }, 409)
    if (move.from.id !== fromOrgId) return gone()
    if (toOrgId === fromOrgId) return reply({ error: 'This pool is already there.' }, 400)
    const target = move.targets.find((t) => t.id === toOrgId)
    if (!target) return reply({ error: 'That organization is not there any more.' }, 404)

    // Only someone who runs it today and would stop: this never gives the pool to anyone new
    const kept = target.stops.map((s) => s.userId).filter((id) => keep.includes(id))
    return (await movePool({ poolId, fromOrgId, toOrgId, keep: kept, actor: me })) ? reply({ success: true }) : gone()
  } catch (error) {
    console.error('[admin/move-pool]', error instanceof Error ? error.message : 'the move failed')
    return reply({ error: 'The pool was not moved. Try again.' }, 500)
  }
}
