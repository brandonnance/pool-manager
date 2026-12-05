/**
 * @fileoverview Refresh a Bowl Buster pool from ESPN
 * @route POST /api/bowl/sync
 * @auth Pool commissioner, org admin, or super admin
 *
 * @request_body
 * - bowlPoolId: string
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireBowlCommissioner, syncBowlPool } from '@/lib/bowl/server'

export const maxDuration = 30

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const bowlPoolId = typeof body.bowlPoolId === 'string' ? body.bowlPoolId : ''
    if (!bowlPoolId) return NextResponse.json({ error: 'bowlPoolId required' }, { status: 400 })

    const admin = createAdminClient()
    const auth = await requireBowlCommissioner(admin, bowlPoolId)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

    const result = await syncBowlPool(admin, bowlPoolId)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 502 })
    return NextResponse.json({ success: true, games: result.games, pending: result.pending })
  } catch (error) {
    console.error('[bowl/sync]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
