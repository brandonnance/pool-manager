/**
 * @fileoverview Commissioner-editable NFL Desperation pool settings
 * @route POST /api/desperation/settings
 * @auth Pool commissioner
 *
 * @request_body
 * - ndPoolId: string
 * - self_join_enabled?: boolean     anyone with the public link can create an entry
 * - allow_midseason_join?: boolean  joining stays open after Week 1 (Rule 18)
 * - pool_status?: 'open'            move a draft pool to open (pools.status); the public join
 *                                   link rejects everyone while the pool is still a draft
 * - pool_status?: 'completed'       finish the pool, once the season and the playoff week are
 *                                   final. Joining closes; private links and the board stay up
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getWeeks, requireCommissioner } from '@/lib/desperation/server'
import { seasonOver } from '@/lib/desperation/playoff'
import type { Database } from '@/types/database'

const EDITABLE = ['self_join_enabled', 'allow_midseason_join'] as const
/** The pools.status changes this route makes, and the one status each starts from. There is no way back. */
const COMES_FROM = { open: 'draft', completed: 'open' } as const

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const ndPoolId = typeof body.ndPoolId === 'string' ? body.ndPoolId : null
    if (!ndPoolId) return NextResponse.json({ error: 'ndPoolId required' }, { status: 400 })

    const admin = createAdminClient()
    const auth = await requireCommissioner(admin, ndPoolId)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
    // The commissioner's own changes: the change history records them under their name
    const acting = createAdminClient({ actor: auth.userId })

    const patch: Database['public']['Tables']['nd_pools']['Update'] = {}
    for (const key of EDITABLE) {
      if (typeof body[key] === 'boolean') patch[key] = body[key]
    }
    const target: keyof typeof COMES_FROM | null =
      body.pool_status === 'open' || body.pool_status === 'completed' ? body.pool_status : null
    if (Object.keys(patch).length === 0 && !target) {
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
    }

    if (target) {
      const { data: current } = await admin.from('pools').select('status').eq('id', auth.pool.id).single()
      if (!current) return NextResponse.json({ error: 'Pool not found' }, { status: 404 })
      if (current.status !== target) {
        if (current.status !== COMES_FROM[target]) {
          return NextResponse.json({ error: target === 'open' ? 'This pool is finished. It cannot be opened again.' : 'Open the pool first.' }, { status: 409 })
        }
        if (target === 'completed') {
          const { season_year, grand_prize_week: seasonWeek, playoff_week: playoffWeek } = auth.ndPool
          if (!seasonOver({ seasonWeek, playoffWeek, weeks: await getWeeks(admin, season_year) })) {
            return NextResponse.json({ error: `The season is not over yet. Week ${playoffWeek} has to be final first.` }, { status: 409 })
          }
        }
        const { error: statusError } = await acting.from('pools').update({ status: target }).eq('id', auth.pool.id)
        if (statusError) return NextResponse.json({ error: statusError.message }, { status: 500 })
      }
    }

    let settings = { self_join_enabled: auth.ndPool.self_join_enabled, allow_midseason_join: auth.ndPool.allow_midseason_join }
    if (Object.keys(patch).length > 0) {
      const { data, error } = await acting
        .from('nd_pools')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', ndPoolId)
        .select('self_join_enabled, allow_midseason_join')
        .single()
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      settings = data
    }

    return NextResponse.json({ success: true, ...settings, ...(target ? { pool_status: target } : {}) })
  } catch (error) {
    console.error('[nd/settings]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
