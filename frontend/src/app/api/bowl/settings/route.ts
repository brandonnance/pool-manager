/**
 * @fileoverview Commissioner-editable Bowl Buster settings
 * @route POST /api/bowl/settings
 * @auth Pool commissioner, org admin, or super admin
 *
 * @request_body
 * - bowlPoolId: string
 * - action: 'set_included'
 *     gameId: string, included: boolean  (bowl rows only; refused once any entry exists)
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireBowlCommissioner } from '@/lib/bowl/server'
import { planSetIncluded } from '@/lib/bowl/settings'

function errorMessage(e: unknown): string {
  if (typeof e === 'object' && e !== null && 'message' in e && typeof e.message === 'string' && e.message) return e.message
  return 'Database error'
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const bowlPoolId = typeof body.bowlPoolId === 'string' ? body.bowlPoolId : ''
    if (!bowlPoolId) return NextResponse.json({ error: 'bowlPoolId required' }, { status: 400 })

    const admin = createAdminClient()
    const auth = await requireBowlCommissioner(admin, bowlPoolId)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

    if (body.action !== 'set_included') return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    const gameId = typeof body.gameId === 'string' ? body.gameId : ''
    if (!gameId || typeof body.included !== 'boolean') {
      return NextResponse.json({ error: 'gameId and included required' }, { status: 400 })
    }

    const [gamesRes, entriesRes] = await Promise.all([
      admin.from('bowl_games').select('id, round, included, voided, kickoff_at').eq('bowl_pool_id', bowlPoolId),
      admin.from('bowl_entries').select('id', { count: 'exact', head: true }).eq('bowl_pool_id', bowlPoolId),
    ])
    if (gamesRes.error) return NextResponse.json({ error: errorMessage(gamesRes.error) }, { status: 500 })
    if (entriesRes.error) return NextResponse.json({ error: errorMessage(entriesRes.error) }, { status: 500 })

    const plan = planSetIncluded({
      pool: auth.bowlPool,
      games: gamesRes.data ?? [],
      gameId,
      included: body.included,
      entryCount: entriesRes.count ?? 0,
    })
    if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: plan.status })

    const { error: gameErr } = await admin.from('bowl_games').update({ included: body.included }).eq('id', gameId).eq('bowl_pool_id', bowlPoolId)
    if (gameErr) return NextResponse.json({ error: errorMessage(gameErr) }, { status: 500 })
    if (plan.lockAt !== undefined) {
      const { error: lockErr } = await admin.from('bowl_pools').update({ lock_at: plan.lockAt }).eq('id', bowlPoolId)
      if (lockErr) return NextResponse.json({ error: errorMessage(lockErr) }, { status: 500 })
    }
    return NextResponse.json({ success: true, lockAt: plan.lockAt })
  } catch (error) {
    console.error('[bowl/settings]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
