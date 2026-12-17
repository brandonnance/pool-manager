/**
 * @fileoverview Commissioner actions on Bowl Buster entrants
 * @route POST /api/bowl/entrants
 * @auth Pool commissioner, org admin, or super admin
 *
 * @request_body
 * - bowlPoolId: string
 * - action: 'resend'          entrantId  (re-sends the confirmation for their most recent entry;
 *                             429 if one went out under a minute ago)
 * - action: 'update_entrant'  entrantId, name?, email?  (an email change makes a new private link and
 *                             emails it to the new address; 409 if another person here has that email)
 * - action: 'remove_entry'    entryId  (the person goes too when it was their only entry)
 * - action: 'set_active'      entrantId, active: boolean  (turns a person's private link off or on)
 * - action: 'set_verified'    entryId, verified: boolean  (the commissioner's own mark on an entry, at any time;
 *                             it changes nothing a player sees)
 * - action: 'notify_repick'   mode: 'new' | 'all', after?: string  (emails each active person who owes a pick on a
 *                             reopened game, one at a time, in entrant-id order; 'new' skips anyone already told
 *                             since their newest reopen. Stops at the time budget or the first daily- or monthly-quota refusal.
 *                             `after` is the cursor: only people whose id is greater are attempted, so a continued
 *                             run never emails anyone twice. Reply: sent, failed, remaining, skipped, quota, last
 *                             (the id of the last person attempted). 409 once picks are locked.)
 *
 * The private link is only ever emailed: this response says whether the send worked and nothing else.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { errorMessage, requireBowlCommissioner, type Admin, type BowlCommissionerCheck } from '@/lib/bowl/server'
import { buildConfirmationInput, canResendNow } from '@/lib/bowl/emails'
import { newAccessToken, REPICK_REMIND_COOLDOWN_MS, REPICK_SEND_BUDGET_MS, REPICK_SEND_GAP_MS, sendConfirmation, sendRepickNotice } from '@/lib/bowl/send'
import { EMAIL_IN_USE_ERROR, planEntrantUpdate } from '@/lib/bowl/entrant-admin'
import { beforeLock, buildSheet } from '@/lib/bowl/entry-rules'
import { noticeTargets, owedPicks, reopenedGameIds, type NoticeMode } from '@/lib/bowl/repick'

type Commissioner = Extract<BowlCommissionerCheck, { ok: true }>
type SendResult = { ok: true; emailed: boolean } | { ok: false; status: number; error: string }

/**
 * Email the confirmation for a person's most recent entry and record the outcome (sendConfirmation
 * stamps or stores the error). The person has already been checked to belong to this pool.
 */
async function sendLatestConfirmation(admin: Admin, auth: Commissioner, bowlPoolId: string, entrantId: string): Promise<SendResult> {
  const { data: entry, error: entryErr } = await admin
    .from('bowl_entries')
    .select('id, entry_name, tiebreaker')
    .eq('entrant_id', entrantId)
    .order('submitted_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (entryErr) return { ok: false, status: 500, error: errorMessage(entryErr) }
  if (!entry) return { ok: false, status: 404, error: 'This person has no entries.' }

  const [picksRes, gamesRes] = await Promise.all([
    admin.from('bowl_picks').select('game_id, team_id').eq('entry_id', entry.id),
    admin.from('bowl_games').select('*').eq('bowl_pool_id', bowlPoolId),
  ])
  if (picksRes.error) return { ok: false, status: 500, error: errorMessage(picksRes.error) }
  if (gamesRes.error) return { ok: false, status: 500, error: errorMessage(gamesRes.error) }

  const sheet = buildSheet(auth.bowlPool, auth.pool.name, gamesRes.data ?? [], 0)
  const input = buildConfirmationInput({
    sheet,
    entryName: entry.entry_name,
    tiebreaker: entry.tiebreaker,
    picks: (picksRes.data ?? []).map(p => ({ gameId: p.game_id, teamId: p.team_id })),
  })
  const emailed = await sendConfirmation(admin, entrantId, input, auth.bowlPool.public_slug)
  return { ok: true, emailed }
}

const PICK_PAGE = 1000

/** Who owes what, and the notices sent now. Reads only what it needs: no address and no token reach this function. */
async function notifyRepick(admin: Admin, auth: Commissioner, bowlPoolId: string, mode: NoticeMode, after: string | null): Promise<NextResponse> {
  if (!beforeLock(auth.bowlPool, auth.pool.status, new Date())) return fail(409, 'Picks are locked. Nobody can make a pick now.')

  const [gamesRes, entriesRes, entrantsRes] = await Promise.all([
    admin.from('bowl_games').select('*').eq('bowl_pool_id', bowlPoolId),
    admin.from('bowl_entries').select('id, entrant_id, entry_name').eq('bowl_pool_id', bowlPoolId),
    admin.from('bowl_entrants').select('id, name, active, confirmation_sent_at, repick_notice_sent_at').eq('bowl_pool_id', bowlPoolId),
  ])
  if (gamesRes.error) return fail(500, errorMessage(gamesRes.error))
  if (entriesRes.error) return fail(500, errorMessage(entriesRes.error))
  if (entrantsRes.error) return fail(500, errorMessage(entrantsRes.error))
  const games = gamesRes.data ?? []
  const entries = entriesRes.data ?? []
  const entrants = entrantsRes.data ?? []

  // Only the picks of reopened games; pages in a fixed order so none is skipped or repeated.
  const reopened = reopenedGameIds(games)
  const picks: Array<{ entry_id: string; game_id: string; team_id: string }> = []
  if (reopened.length > 0) {
    for (let from = 0; ; from += PICK_PAGE) {
      const { data, error } = await admin
        .from('bowl_picks')
        .select('entry_id, game_id, team_id')
        .in('game_id', reopened)
        .order('entry_id')
        .order('game_id')
        .range(from, from + PICK_PAGE - 1)
      if (error) return fail(500, errorMessage(error))
      picks.push(...(data ?? []))
      if ((data?.length ?? 0) < PICK_PAGE) break
    }
  }

  const owed = owedPicks({ games, entries, picks })
  const { send, skipped } = noticeTargets({ owed, entrants, mode })
  const targets = after === null ? send : send.filter(id => id > after)
  const names = new Map(entrants.map(e => [e.id, e.name]))

  let sent = 0
  let failed = 0
  let quota = false
  let last: string | null = null
  let attempted = 0
  const started = Date.now()
  // Who counts as already told: 'new' = stamped since their newest reopen; 'all' = stamped within the cooldown.
  const newest = new Map<string, number>()
  for (const o of owed) newest.set(o.entrantId, Math.max(newest.get(o.entrantId) ?? -Infinity, Date.parse(o.reopenedAt)))
  const remindSince = new Date(started - REPICK_REMIND_COOLDOWN_MS).toISOString()
  let gap = false // a gap is owed only after something was actually sent
  for (const id of targets) {
    if (attempted > 0) {
      if (Date.now() - started >= REPICK_SEND_BUDGET_MS) break
      if (gap) {
        await new Promise(resolve => setTimeout(resolve, REPICK_SEND_GAP_MS))
        if (Date.now() - started >= REPICK_SEND_BUDGET_MS) break
      }
    }
    const byEntry = new Map<string, { entryName: string; games: string[] }>()
    for (const o of owed) {
      if (o.entrantId !== id) continue
      const e = byEntry.get(o.entryId) ?? { entryName: o.entryName, games: [] }
      e.games.push(o.gameLabel)
      byEntry.set(o.entryId, e)
    }
    attempted++
    last = id
    const outcome = await sendRepickNotice(
      admin, id,
      { poolName: auth.pool.name, name: names.get(id) ?? '', lockAt: auth.bowlPool.lock_at!, entries: [...byEntry.values()] },
      auth.bowlPool.public_slug,
      mode === 'new' ? new Date(newest.get(id) ?? started).toISOString() : remindSince,
    )
    gap = outcome !== 'already'
    if (outcome === 'sent') sent++
    else if (outcome === 'failed') failed++
    else if (outcome === 'quota') { quota = true; break }
  }
  return NextResponse.json({ success: true, sent, failed, remaining: targets.length - attempted, skipped: skipped.length, quota, last })
}

const fail = (status: number, error: string) => NextResponse.json({ error }, { status })

/** The email alone may wait 8 seconds; a sent email must not turn into a timeout. */
export const maxDuration = 30

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
    }
    const { bowlPoolId: rawPool, action, entrantId: rawEntrant, entryId: rawEntry } = body as Record<string, unknown>
    const bowlPoolId = typeof rawPool === 'string' ? rawPool : ''
    if (!bowlPoolId) return NextResponse.json({ error: 'bowlPoolId required' }, { status: 400 })

    const admin = createAdminClient()
    const auth = await requireBowlCommissioner(admin, bowlPoolId)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
    // The commissioner's own changes: the change history records them under their name
    const acting = createAdminClient({ actor: auth.userId })

    const entrantId = typeof rawEntrant === 'string' ? rawEntrant : ''

    if (action === 'notify_repick') {
      const { mode, after } = body as Record<string, unknown>
      if (mode !== 'new' && mode !== 'all') return fail(400, "mode must be 'new' or 'all'")
      if (after !== undefined && typeof after !== 'string') return fail(400, 'after must be a string')
      return await notifyRepick(admin, auth, bowlPoolId, mode, after ?? null)
    }

    if (action === 'remove_entry') {
      const entryId = typeof rawEntry === 'string' ? rawEntry : ''
      if (!entryId) return fail(400, 'entryId required')
      const { data: entry, error: findErr } = await admin
        .from('bowl_entries').select('id, entrant_id').eq('id', entryId).eq('bowl_pool_id', bowlPoolId).maybeSingle()
      if (findErr) return fail(500, errorMessage(findErr))
      if (!entry) return fail(404, 'Entry not found.')

      // The picks go with the entry by cascade.
      const { error: delErr } = await acting.from('bowl_entries').delete().eq('id', entry.id).eq('bowl_pool_id', bowlPoolId)
      if (delErr) return fail(500, errorMessage(delErr))

      const { count, error: countErr } = await admin
        .from('bowl_entries').select('id', { count: 'exact', head: true }).eq('entrant_id', entry.entrant_id).eq('bowl_pool_id', bowlPoolId)
      // Only a count of exactly 0 removes the person; an unknown count keeps them.
      if (countErr || count !== 0) return NextResponse.json({ success: true, removedPerson: false })
      const { error: personErr } = await acting.from('bowl_entrants').delete().eq('id', entry.entrant_id).eq('bowl_pool_id', bowlPoolId)
      if (personErr) return fail(500, errorMessage(personErr))
      return NextResponse.json({ success: true, removedPerson: true })
    }

    if (action === 'set_verified') {
      const entryId = typeof rawEntry === 'string' ? rawEntry : ''
      const { verified } = body as Record<string, unknown>
      if (!entryId) return fail(400, 'entryId required')
      if (typeof verified !== 'boolean') return fail(400, 'verified must be true or false')
      const { data: entry, error: findErr } = await admin
        .from('bowl_entries').select('id').eq('id', entryId).eq('bowl_pool_id', bowlPoolId).maybeSingle()
      if (findErr) return fail(500, errorMessage(findErr))
      if (!entry) return fail(404, 'Entry not found.')
      const { error } = await acting.from('bowl_entries').update({ verified }).eq('id', entryId).eq('bowl_pool_id', bowlPoolId)
      if (error) return fail(500, errorMessage(error))
      return NextResponse.json({ success: true })
    }

    if (action !== 'resend' && action !== 'update_entrant' && action !== 'set_active') return fail(400, 'Unknown action')
    if (!entrantId) return fail(400, 'entrantId required')
    const rawActive = (body as Record<string, unknown>).active
    const active = typeof rawActive === 'boolean' ? rawActive : null
    if (action === 'set_active' && active === null) return fail(400, 'active must be true or false')

    // The token is not selected here: sendConfirmation alone reads it.
    const { data: entrant, error: entrantErr } = await admin
      .from('bowl_entrants')
      .select('id, name, email, confirmation_sent_at')
      .eq('id', entrantId)
      .eq('bowl_pool_id', bowlPoolId)
      .maybeSingle()
    if (entrantErr) return fail(500, errorMessage(entrantErr))
    if (!entrant) return fail(404, 'Entrant not found.')

    if (action === 'set_active' && active !== null) {
      const { error } = await acting.from('bowl_entrants').update({ active }).eq('id', entrantId).eq('bowl_pool_id', bowlPoolId)
      if (error) return fail(500, errorMessage(error))
      return NextResponse.json({ success: true })
    }

    if (action === 'update_entrant') {
      const { name, email } = body as Record<string, unknown>
      const plan = planEntrantUpdate(entrant, { name, email })
      if (!plan.ok) return fail(plan.status, plan.error)
      if (Object.keys(plan.patch).length === 0) return NextResponse.json({ success: true, emailed: null })

      const { error } = await acting
        .from('bowl_entrants')
        .update(plan.emailChanged
          ? { ...plan.patch, access_token: newAccessToken(), confirmation_sent_at: null, confirmation_error: null }
          : plan.patch)
        .eq('id', entrantId)
        .eq('bowl_pool_id', bowlPoolId)
      if (error) {
        if (error.code === '23505') return fail(409, EMAIL_IN_USE_ERROR)
        return fail(500, errorMessage(error))
      }
      if (!plan.emailChanged) return NextResponse.json({ success: true, emailed: null })

      // The change is saved; a failed send is reported as emailed: false (the commissioner can press Resend),
      // and so is one that throws before it starts (no sheet to build the email from).
      try {
        const sent = await sendLatestConfirmation(admin, auth, bowlPoolId, entrantId)
        return NextResponse.json({ success: true, emailed: sent.ok ? sent.emailed : false })
      } catch (e) {
        console.error('[bowl/entrants] email changed, confirmation not sent:', errorMessage(e))
        return NextResponse.json({ success: true, emailed: false })
      }
    }

    if (!canResendNow(entrant.confirmation_sent_at, new Date())) {
      return fail(429, 'Just sent. Wait a minute before sending again.')
    }
    const sent = await sendLatestConfirmation(acting, auth, bowlPoolId, entrantId)
    if (!sent.ok) return fail(sent.status, sent.error)
    return NextResponse.json({ success: true, emailed: sent.emailed })
  } catch (error) {
    console.error('[bowl/entrants]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
