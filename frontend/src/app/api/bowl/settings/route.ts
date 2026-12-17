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
 * - action: 'slot_options'    gameId  (a playoff row; reply { options: SlotOption[] }, ESPN's playoff games of its round it
 *     can be matched to; 502 when ESPN can't be reached or lists no game)
 * - action: 'match_slot'      gameId, espnEventId  (checked against ESPN's current list by `planMatch`, 502 when ESPN can't be
 *     reached or lists no game; written only while the row is still unmatched, 409 otherwise or when another row took that
 *     game; then a sync from the same ESPN reply, reply { success, synced })
 * - action: 'unmatch_slot'    gameId  (`planUnmatch`; written only while the row still names no team, 409 otherwise)
 * - action: 'finish_pool'    (409 NOT_OVER_ERROR until every counted game is voided or final with a result; then sets pools.status to
 *     'completed'; a pool already completed answers success and writes nothing)
 *   Matching works before and after the lock: a match is not a pick change (spec §12.4).
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { errorMessage, requireBowlCommissioner, syncBowlPool } from '@/lib/bowl/server'
import { fetchPostseason, mapBowlEvent, type MappedBowlGame } from '@/lib/bowl/espn'
import { asSeeds, countedScoreGames, detachedSlotPatch } from '@/lib/bowl/sync'
import { MATCH_ERRORS, planMatch, planUnmatch, slotOptions } from '@/lib/bowl/slot-match'
import { NOT_OVER_ERROR } from '@/lib/bowl/entry-rules'
import { poolOver } from '@/lib/bowl/scoring'
import { planConfirmChange, planUnvoid, planVoid, type GameActionPlan } from '@/lib/bowl/game-actions'
import { SEEDS_CHANGED_WHILE_CONFIRMING_ERROR, entryCountOrSome, planConfirmSeeds, planOpenEntries, planSetIncluded, planSetSeeds } from '@/lib/bowl/settings'
import type { Database } from '@/types/database'

type PoolPatch = Database['public']['Tables']['bowl_pools']['Update']

/** match_slot and set_seeds each wait on ESPN once (up to 8 seconds) besides their database work. */
export const maxDuration = 30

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
    // What the commissioner does goes through `acting`, which the change history records under their
    // name. What follows from it (cleared picks, the lock time, a sync) stays on `admin`, which it doesn't.
    const acting = createAdminClient({ actor: auth.userId })

    const writePool = async (patch: PoolPatch) => {
      const { error } = await acting.from('bowl_pools').update(patch).eq('id', bowlPoolId)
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
      const { error: gameErr } = await acting.from('bowl_games').update(plan.patch).eq('id', gameId).eq('bowl_pool_id', bowlPoolId)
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
    /**
     * ESPN's postseason as fetched (`events`, handed on to the sync after a match so ESPN is asked once)
     * and as the sync maps it (`mapped`); null when ESPN can't be reached or its reply maps to no game,
     * which the sync treats as a failure too. Read before the rows, so the check sees the latest rows.
     */
    const espnGames = async (): Promise<{ events: unknown[]; mapped: MappedBowlGame[] } | null> => {
      try {
        const { events } = await fetchPostseason(auth.bowlPool.season_year)
        const mapped = events.map(mapBowlEvent).filter((g): g is MappedBowlGame => g !== null)
        if (mapped.length === 0) {
          console.error('[bowl/settings] ESPN listed no postseason games')
          return null
        }
        return { events, mapped }
      } catch (e) {
        console.error('[bowl/settings] ESPN', errorMessage(e))
        return null
      }
    }
    const espnDown = () => NextResponse.json({ error: MATCH_ERRORS.espnDown }, { status: 502 })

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
        const { error: seedsErr } = await acting.from('bowl_pools').update(plan.patch).eq('id', bowlPoolId)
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
            return NextResponse.json({ error: 'Seeds saved, but the playoff games could not be reset. Press Check scores now.' }, { status: 500 })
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
        const { data: confirmed, error: confirmErr } = await acting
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
      case 'slot_options': {
        const gameId = typeof body.gameId === 'string' ? body.gameId : ''
        if (!gameId) return NextResponse.json({ error: 'gameId required' }, { status: 400 })
        const espn = await espnGames()
        if (!espn) return espnDown()
        const gamesRes = await loadGames()
        if (gamesRes.error) return fail(gamesRes.error)
        const games = gamesRes.data ?? []
        const row = games.find(g => g.id === gameId)
        if (!row) return NextResponse.json({ error: MATCH_ERRORS.notFound }, { status: 404 })
        return NextResponse.json({ options: slotOptions(row, games, espn.mapped, asSeeds(auth.bowlPool.playoff_seeds)) })
      }
      case 'match_slot': {
        const gameId = typeof body.gameId === 'string' ? body.gameId : ''
        const espnEventId = typeof body.espnEventId === 'string' ? body.espnEventId : ''
        if (!gameId || !espnEventId) return NextResponse.json({ error: 'gameId and espnEventId required' }, { status: 400 })
        const espn = await espnGames()
        if (!espn) return espnDown()
        const gamesRes = await loadGames()
        if (gamesRes.error) return fail(gamesRes.error)
        const plan = planMatch({ games: gamesRes.data ?? [], gameId, espnEventId, mapped: espn.mapped, seeds: asSeeds(auth.bowlPool.playoff_seeds) })
        if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: plan.status })
        // The write rides on the row still being unmatched, so a match made since the read is never
        // overwritten. (bowl_pool_id, espn_event_id) is unique: the same game matched to another row
        // since the read fails here, and nothing is written.
        const { data: matched, error: matchErr } = await acting
          .from('bowl_games')
          .update({ espn_event_id: plan.espnEventId })
          .eq('id', gameId)
          .eq('bowl_pool_id', bowlPoolId)
          .is('espn_event_id', null)
          .select('id')
          .maybeSingle()
        if (matchErr?.code === '23505') return NextResponse.json({ error: MATCH_ERRORS.takenElsewhere }, { status: 409 })
        if (matchErr) return fail(matchErr)
        if (!matched) return NextResponse.json({ error: MATCH_ERRORS.alreadyMatched }, { status: 409 })
        // The sync fills the name, the kickoff and any teams, from the reply the check used (ESPN is
        // asked once, and the sync sees exactly what was checked). The match stands whether or not it runs.
        let synced = false
        try {
          synced = (await syncBowlPool(admin, bowlPoolId, { fetch: async () => ({ events: espn.events }) })).ok
        } catch (e) {
          console.error('[bowl/settings] sync after match_slot', errorMessage(e))
        }
        return NextResponse.json({ success: true, synced })
      }
      case 'unmatch_slot': {
        const gameId = typeof body.gameId === 'string' ? body.gameId : ''
        if (!gameId) return NextResponse.json({ error: 'gameId required' }, { status: 400 })
        const gamesRes = await loadGames()
        if (gamesRes.error) return fail(gamesRes.error)
        const plan = planUnmatch({ games: gamesRes.data ?? [], gameId })
        if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: plan.status })
        // The write rides on the row still naming no team: a team ESPN named since the read backs the match.
        const { data: unmatched, error: unmatchErr } = await acting
          .from('bowl_games')
          .update(plan.patch)
          .eq('id', gameId)
          .eq('bowl_pool_id', bowlPoolId)
          .is('home_team', null)
          .is('away_team', null)
          .select('id')
          .maybeSingle()
        if (unmatchErr) return fail(unmatchErr)
        if (!unmatched) return NextResponse.json({ error: MATCH_ERRORS.backedByTeams }, { status: 409 })
        return NextResponse.json({ success: true })
      }
      case 'finish_pool': {
        if (auth.pool.status === 'completed') return NextResponse.json({ success: true })
        const gamesRes = await loadGames()
        if (gamesRes.error) return fail(gamesRes.error)
        if (!poolOver(countedScoreGames(gamesRes.data ?? []))) return NextResponse.json({ error: NOT_OVER_ERROR }, { status: 409 })
        const { error: finishErr } = await acting.from('pools').update({ status: 'completed' }).eq('id', auth.pool.id)
        if (finishErr) return fail(finishErr)
        return NextResponse.json({ success: true })
      }
      default:
        return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    }
  } catch (error) {
    console.error('[bowl/settings]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
