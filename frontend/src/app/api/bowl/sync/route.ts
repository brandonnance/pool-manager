/**
 * @fileoverview Refresh a Bowl Buster pool from ESPN
 * @route POST /api/bowl/sync
 * @auth Pool commissioner, org admin, or super admin
 *
 * @request_body
 * - bowlPoolId: string
 *
 * Takes the pool's sync claim first, as the background and live syncs do: 409 { error: SYNC_BUSY_ERROR }
 * while another sync's claim is younger than MANUAL_SYNC_CLAIM_TTL_MS.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { MANUAL_SYNC_CLAIM_TTL_MS, SYNC_BUSY_ERROR, claimBowlSync, requireBowlCommissioner, syncBowlPool } from '@/lib/bowl/server'

export const maxDuration = 30

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json().catch(() => null)
    // A JSON null, an array or a number is a bad request, not a crash.
    const raw = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>).bowlPoolId : undefined
    const bowlPoolId = typeof raw === 'string' ? raw : ''
    if (!bowlPoolId) return NextResponse.json({ error: 'bowlPoolId required' }, { status: 400 })

    const admin = createAdminClient()
    const auth = await requireBowlCommissioner(admin, bowlPoolId)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

    const claim = await claimBowlSync(admin, bowlPoolId, new Date(), MANUAL_SYNC_CLAIM_TTL_MS)
    if (claim === 'busy') return NextResponse.json({ error: SYNC_BUSY_ERROR }, { status: 409 })
    if (claim === 'error') return NextResponse.json({ error: 'Sync failed' }, { status: 500 })

    const result = await syncBowlPool(admin, bowlPoolId)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 502 })
    return NextResponse.json({ success: true, games: result.games, pending: result.pending })
  } catch (error) {
    console.error('[bowl/sync]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
