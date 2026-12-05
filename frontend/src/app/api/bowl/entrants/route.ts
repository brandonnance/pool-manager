/**
 * @fileoverview Commissioner actions on Bowl Buster entrants
 * @route POST /api/bowl/entrants
 * @auth Pool commissioner, org admin, or super admin
 *
 * @request_body
 * - bowlPoolId: string
 * - action: 'resend'   entrantId: string  (re-sends the confirmation for their most recent entry;
 *                      429 if one went out under a minute ago)
 *
 * The private link is only ever emailed: this response says whether the send worked and nothing else.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { errorMessage, requireBowlCommissioner } from '@/lib/bowl/server'
import { buildConfirmationInput, canResendNow } from '@/lib/bowl/emails'
import { sendConfirmation } from '@/lib/bowl/send'
import { buildSheet } from '@/lib/bowl/entry-rules'

/** The email alone may wait 8 seconds; a sent email must not turn into a timeout. */
export const maxDuration = 30

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
    }
    const { bowlPoolId: rawPool, action, entrantId: rawEntrant } = body as Record<string, unknown>
    const bowlPoolId = typeof rawPool === 'string' ? rawPool : ''
    if (!bowlPoolId) return NextResponse.json({ error: 'bowlPoolId required' }, { status: 400 })

    const admin = createAdminClient()
    const auth = await requireBowlCommissioner(admin, bowlPoolId)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

    if (action !== 'resend') return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    const entrantId = typeof rawEntrant === 'string' ? rawEntrant : ''
    if (!entrantId) return NextResponse.json({ error: 'entrantId required' }, { status: 400 })

    // The token and address are not selected here: sendConfirmation alone reads them.
    const { data: entrant, error: entrantErr } = await admin
      .from('bowl_entrants')
      .select('id, confirmation_sent_at')
      .eq('id', entrantId)
      .eq('bowl_pool_id', bowlPoolId)
      .maybeSingle()
    if (entrantErr) return NextResponse.json({ error: errorMessage(entrantErr) }, { status: 500 })
    if (!entrant) return NextResponse.json({ error: 'Entrant not found.' }, { status: 404 })

    if (!canResendNow(entrant.confirmation_sent_at, new Date())) {
      return NextResponse.json({ error: 'Just sent. Wait a minute before sending again.' }, { status: 429 })
    }

    const { data: entry, error: entryErr } = await admin
      .from('bowl_entries')
      .select('id, entry_name, tiebreaker')
      .eq('entrant_id', entrantId)
      .order('submitted_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (entryErr) return NextResponse.json({ error: errorMessage(entryErr) }, { status: 500 })
    if (!entry) return NextResponse.json({ error: 'This person has no entries.' }, { status: 404 })

    const [picksRes, gamesRes] = await Promise.all([
      admin.from('bowl_picks').select('game_id, team_id').eq('entry_id', entry.id),
      admin.from('bowl_games').select('*').eq('bowl_pool_id', bowlPoolId),
    ])
    if (picksRes.error) return NextResponse.json({ error: errorMessage(picksRes.error) }, { status: 500 })
    if (gamesRes.error) return NextResponse.json({ error: errorMessage(gamesRes.error) }, { status: 500 })

    const sheet = buildSheet(auth.bowlPool, auth.pool.name, gamesRes.data ?? [], 0)
    const input = buildConfirmationInput({
      sheet,
      entryName: entry.entry_name,
      tiebreaker: entry.tiebreaker,
      picks: (picksRes.data ?? []).map(p => ({ gameId: p.game_id, teamId: p.team_id })),
    })
    const emailed = await sendConfirmation(admin, entrantId, input, auth.bowlPool.public_slug)
    return NextResponse.json({ success: true, emailed })
  } catch (error) {
    console.error('[bowl/entrants]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
