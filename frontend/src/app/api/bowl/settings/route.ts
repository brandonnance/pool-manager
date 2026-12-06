/**
 * @fileoverview Commissioner-editable Bowl Buster settings
 * @route POST /api/bowl/settings
 * @auth Pool commissioner, org admin, or super admin
 *
 * @request_body
 * - bowlPoolId: string
 * - action: 'set_included'
 *     gameId: string, included: boolean  (bowl rows only; allowed with entries in, refused after the lock; a drop deletes the
 *     game's picks and clears any held change, an add reopens it for everyone; a game already as asked writes nothing)
 * - action: 'confirm_change'  gameId, seen: what the commissioner saw ({ kind, home, away }); 409 if it changed
 * - action: 'void_game'       gameId, reason (after the lock only)
 * - action: 'unvoid_game'     gameId (after the lock only)
 * - action: 'set_seeds'       seeds: { '1'..'12': team id }  (refused once any entry exists; the playoff rows are detached and re-synced,
 *     reply { success, synced })
 * - action: 'confirm_seeds'   seeds: { '1'..'12': team id } as the commissioner saw them (409 if they differ)
 * - action: 'open_entries'    (409 with blockers when it can't open yet)
 * - action: 'close_entries'
 * - action: 'set_allow_edits' value: boolean
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { errorMessage, requireBowlCommissioner, syncBowlPool } from '@/lib/bowl/server'
import { detachedSlotPatch } from '@/lib/bowl/sync'
import { planConfirmChange, planUnvoid, planVoid, type GameActionPlan } from '@/lib/bowl/game-actions'
import { SEEDS_CHANGED_WHILE_CONFIRMING_ERROR, entryCountOrSome, planConfirmSeeds, planOpenEntries, planSetIncluded, planSetSeeds } from '@/lib/bowl/settings'
import type { Database } from '@/types/database'

type PoolPatch = Database['public']['Tables']['bowl_pools']['Update']

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
    }
    const bowlPoolId = typeof body.bowlPoolId === 'string' ? body.bowlPoolId : ''
    if (!bowlPoolId) return NextResponse.json({ error: 'bowlPoolId required' }, { status: 400 })

    const admin = createAdminClient()
    const auth = await requireBowlCommissioner(admin, bowlPoolId)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

    const writePool = async (patch: PoolPatch) => {
      const { error } = await admin.from('bowl_pools').update(patch).eq('id', bowlPoolId)
      if (error) return NextResponse.json({ error: errorMessage(error) }, { status: 500 })
      return NextResponse.json({ success: true })
    }
    const countEntries = () =>
      admin.from('bowl_entries').select('id', { count: 'exact', head: true }).eq('bowl_pool_id', bowlPoolId)
    const loadGames = () => admin.from('bowl_games').select('*').eq('bowl_pool_id', bowlPoolId)

    const fail = (error: unknown) => NextResponse.json({ error: errorMessage(error) }, { status: 500 })
    const deletePicks = async (gameId: string, clear: 'none' | 'all' | { teamIds: string[] }) => {
      if (clear === 'none') return null
      if (clear === 'all') {
        const { error } = await admin.from('bowl_picks').delete().eq('game_id', gameId)
        return error
      }
      for (const teamId of clear.teamIds) {
        const { error } = await admin.from('bowl_picks').delete().eq('game_id', gameId).eq('team_id', teamId)
        if (error) return error
      }
      return null
    }
    /**
     * Write a game plan in its order. A swap deletes the departed picks first and patches the row
     * second (a failed patch leaves the held change to confirm again); a drop patches first, and a
     * failed pick delete is only logged (a pick on a dropped game counts for nothing).
     */
    const applyGamePlan = async (gameId: string, plan: Extract<GameActionPlan, { ok: true }>) => {
      if (plan.clearFirst) {
        const delErr = await deletePicks(gameId, plan.clearPicks)
        if (delErr) return fail(delErr)
      }
      const { error: gameErr } = await admin.from('bowl_games').update(plan.patch).eq('id', gameId).eq('bowl_pool_id', bowlPoolId)
      if (gameErr) return fail(gameErr)
      if (!plan.clearFirst) {
        const delErr = await deletePicks(gameId, plan.clearPicks)
        if (delErr) console.error('[bowl/settings] picks left on a dropped game', errorMessage(delErr))
      }
      if (plan.lockAt !== undefined) {
        const { error: lockErr } = await admin.from('bowl_pools').update({ lock_at: plan.lockAt }).eq('id', bowlPoolId)
        if (lockErr) return fail(lockErr)
      }
      return NextResponse.json(plan.lockAt === undefined ? { success: true } : { success: true, lockAt: plan.lockAt })
    }

    switch (body.action) {
      case 'set_included': {
        const gameId = typeof body.gameId === 'string' ? body.gameId : ''
        if (!gameId || typeof body.included !== 'boolean') {
          return NextResponse.json({ error: 'gameId and included required' }, { status: 400 })
        }
        const now = new Date()
        const [gamesRes, entriesRes] = await Promise.all([loadGames(), countEntries()])
        if (gamesRes.error) return fail(gamesRes.error)
        if (entriesRes.error) return fail(entriesRes.error)
        const plan = planSetIncluded({
          pool: auth.bowlPool, games: gamesRes.data ?? [], gameId, included: body.included, entryCount: entryCountOrSome(entriesRes.count), now,
        })
        if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: plan.status })
        if (plan.noop) return NextResponse.json({ success: true })
        return applyGamePlan(gameId, {
          ok: true,
          // A drop clears any held change too: nothing on a dropped row is waiting on the commissioner.
          patch: body.included
            ? (plan.reopens ? { included: true, reopened_at: now.toISOString() } : { included: true })
            : { included: false, pending_change: null },
          clearPicks: !body.included && plan.clearsPicks ? 'all' : 'none',
          clearFirst: false,
          lockAt: plan.lockAt,
        })
      }
      case 'confirm_change':
      case 'void_game':
      case 'unvoid_game': {
        const gameId = typeof body.gameId === 'string' ? body.gameId : ''
        if (!gameId) return NextResponse.json({ error: 'gameId required' }, { status: 400 })
        const gamesRes = await loadGames()
        if (gamesRes.error) return fail(gamesRes.error)
        const games = gamesRes.data ?? []
        const now = new Date()
        const plan =
          body.action === 'confirm_change' ? planConfirmChange({ pool: auth.bowlPool, games, gameId, seen: body.seen, now })
          : body.action === 'void_game' ? planVoid({ pool: auth.bowlPool, games, gameId, reason: body.reason, now })
          : planUnvoid({ pool: auth.bowlPool, games, gameId, now })
        if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: plan.status })
        return applyGamePlan(gameId, plan)
      }
      case 'set_seeds': {
        const [gamesRes, entriesRes] = await Promise.all([loadGames(), countEntries()])
        if (gamesRes.error) return NextResponse.json({ error: errorMessage(gamesRes.error) }, { status: 500 })
        if (entriesRes.error) return NextResponse.json({ error: errorMessage(entriesRes.error) }, { status: 500 })
        const plan = planSetSeeds({
          pool: auth.bowlPool, games: gamesRes.data ?? [], entryCount: entryCountOrSome(entriesRes.count), seeds: body.seeds,
        })
        if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: plan.status })
        const { error: seedsErr } = await admin.from('bowl_pools').update(plan.patch).eq('id', bowlPoolId)
        if (seedsErr) return fail(seedsErr)
        // Rows matched to ESPN events under the old seeds let go, one update per round (the placeholder
        // name differs by round), then a sync matches them again under the new ones.
        for (const round of ['r1', 'qf', 'sf', 'final'] as const) {
          const { error: detachErr } = await admin
            .from('bowl_games')
            .update(detachedSlotPatch(round))
            .eq('bowl_pool_id', bowlPoolId)
            .eq('round', round)
          if (detachErr) {
            console.error('[bowl/settings] playoff games not reset', errorMessage(detachErr))
            return NextResponse.json({ error: 'Seeds saved, but the playoff games could not be reset. Press Sync.' }, { status: 500 })
          }
        }
        let synced = false
        try {
          synced = (await syncBowlPool(admin, bowlPoolId)).ok
        } catch (e) {
          console.error('[bowl/settings] sync after set_seeds', errorMessage(e))
        }
        return NextResponse.json({ success: true, synced })
      }
      case 'confirm_seeds': {
        const plan = planConfirmSeeds({ ...auth.bowlPool, shown: body.seeds })
        if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: plan.status })
        if (!plan.patch) return NextResponse.json({ success: true })
        // The write rides on the pool still being unconfirmed and carries the checked seeds, so a
        // sync landing since the read can't leave seeds the commissioner never saw marked confirmed.
        const { data: confirmed, error: confirmErr } = await admin
          .from('bowl_pools')
          .update(plan.patch)
          .eq('id', bowlPoolId)
          .eq('seeds_confirmed', false)
          .select('id')
          .maybeSingle()
        if (confirmErr) return NextResponse.json({ error: errorMessage(confirmErr) }, { status: 500 })
        if (!confirmed) return NextResponse.json({ error: SEEDS_CHANGED_WHILE_CONFIRMING_ERROR }, { status: 409 })
        return NextResponse.json({ success: true })
      }
      case 'open_entries': {
        const gamesRes = await loadGames()
        if (gamesRes.error) return NextResponse.json({ error: errorMessage(gamesRes.error) }, { status: 500 })
        const plan = planOpenEntries(auth.bowlPool, gamesRes.data ?? [], new Date())
        if (!plan.ok) return NextResponse.json({ error: plan.error, blockers: plan.blockers }, { status: plan.status })
        return writePool(plan.patch)
      }
      case 'close_entries':
        return writePool({ entries_open: false })
      case 'set_allow_edits':
        if (typeof body.value !== 'boolean') return NextResponse.json({ error: 'value required' }, { status: 400 })
        return writePool({ allow_edits: body.value })
      default:
        return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    }
  } catch (error) {
    console.error('[bowl/settings]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
