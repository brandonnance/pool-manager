/**
 * @fileoverview Save or clear a pick
 * @route POST /api/desperation/pick
 * @auth Entry access token
 *
 * Enforces the lock rules server-side (Rule 4): a game is editable only while
 * now < min(kickoff, week lock) and the game is still 'scheduled'. Kickoff times not
 * checked with ESPN for an hour are checked first, so a moved game locks on time.
 *
 * @request_body
 * - token: string
 * - gameId: string
 * - selection: 'home' | 'away' | null   (null clears the pick)
 *
 * @response
 * - picks: Record<gameId, 'home'|'away'> | null   the entry's full pick set for that week;
 *   null when the pick saved but the week could not be read back
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getEntryByToken, getFreshWeekGames, getWeeks } from '@/lib/desperation/server'
import { maxPickableWeek } from '@/lib/desperation/schedule'
import { canEditPick } from '@/lib/desperation/visibility'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const { token, gameId, selection } = body as { token?: unknown; gameId?: unknown; selection?: unknown }

    if (typeof token !== 'string' || typeof gameId !== 'string') {
      return NextResponse.json({ error: 'token and gameId required' }, { status: 400 })
    }
    if (selection !== 'home' && selection !== 'away' && selection !== null) {
      return NextResponse.json({ error: 'selection must be home, away, or null' }, { status: 400 })
    }

    const admin = createAdminClient()
    const ctx = await getEntryByToken(admin, token)
    if (!ctx) return NextResponse.json({ error: 'Invalid or inactive link' }, { status: 401 })

    const { data: found } = await admin
      .from('nd_games')
      .select('id, season_year, week_number')
      .eq('id', gameId)
      .single()
    if (!found || found.season_year !== ctx.ndPool.season_year) {
      return NextResponse.json({ error: 'Game not found' }, { status: 404 })
    }

    const weeks = await getWeeks(admin, found.season_year)
    const week = weeks.find((w) => w.week_number === found.week_number)
    if (!week) return NextResponse.json({ error: 'Week not found' }, { status: 404 })

    // Midseason joiners can't pick weeks before they joined (Rule 18)
    if (week.week_number < ctx.entry.joined_week) {
      return NextResponse.json({ error: 'You joined after this week' }, { status: 403 })
    }

    // Only the current week, plus the next one once the current week has locked
    if (week.week_number > maxPickableWeek(weeks)) {
      return NextResponse.json({ error: `Week ${week.week_number} isn't open for picks yet` }, { status: 403 })
    }

    const weekGames = await getFreshWeekGames(admin, week, { ownTurn: true })
    const game = weekGames.find((g) => g.id === found.id)
    if (!game) return NextResponse.json({ error: 'Game not found' }, { status: 404 })

    const now = new Date() // after the refresh, which can take a few seconds
    if (!canEditPick(game, week, now)) {
      return NextResponse.json({ error: 'This game is locked', locked: true }, { status: 409 })
    }

    const { error: saveErr } = selection === null
      ? await admin.from('nd_picks').delete().eq('entry_id', ctx.entry.id).eq('game_id', game.id)
      : await admin
          .from('nd_picks')
          .upsert({ entry_id: ctx.entry.id, game_id: game.id, selection }, { onConflict: 'entry_id,game_id' })
    if (saveErr) {
      console.error('[nd/pick] save failed', saveErr.message)
      return NextResponse.json({ error: "That change didn't save. Please try again." }, { status: 500 })
    }

    // Return the full pick set for this week so the client can reconcile. The pick is saved by now,
    // so a failed read answers null ("keep what you have"), never an empty week.
    const { data: picks } = await admin
      .from('nd_picks')
      .select('game_id, selection')
      .eq('entry_id', ctx.entry.id)
      .in('game_id', weekGames.map((g) => g.id))

    return NextResponse.json({
      success: true,
      picks: picks && Object.fromEntries(picks.map((p) => [p.game_id, p.selection])),
      savedAt: now.toISOString(),
    })
  } catch (error) {
    console.error('[nd/pick]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
