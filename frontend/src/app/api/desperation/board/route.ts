/**
 * @fileoverview Week board for a player: games, own picks, revealed picks of others
 * @route GET /api/desperation/board?token=...&week=N
 * @auth Entry access token
 *
 * Polled by the client on game days. Triggers a throttled ESPN refresh when
 * the week has live or recently-kicked-off games and the data is stale.
 * All visibility gating happens in buildBoard().
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { nextOpenWeek } from '@/lib/desperation/schedule'
import {
  getEntryByToken,
  getFreshWeeks,
  pickCurrentWeek,
  getFreshWeekGames,
  buildBoard,
} from '@/lib/desperation/server'

export async function GET(request: NextRequest) {
  try {
    const token = request.nextUrl.searchParams.get('token') ?? ''
    const weekParam = request.nextUrl.searchParams.get('week')

    const admin = createAdminClient()
    const ctx = await getEntryByToken(admin, token)
    if (!ctx) return NextResponse.json({ error: 'Invalid or inactive link' }, { status: 401 })

    const weeks = await getFreshWeeks(admin, ctx.ndPool.season_year)
    const current = pickCurrentWeek(weeks)
    const next = nextOpenWeek(weeks, current)
    const week = weekParam ? weeks.find((w) => w.week_number === Number(weekParam)) ?? current : current
    if (!week) return NextResponse.json({ error: 'Schedule not loaded yet' }, { status: 404 })

    const games = await getFreshWeekGames(admin, week)
    const board = await buildBoard(admin, ctx, week, games, weeks)
    return NextResponse.json({
      ...board,
      currentWeek: current?.week_number ?? null,
      nextOpenWeek: next?.week_number ?? null,
      weeks: weeks.map((w) => ({ week_number: w.week_number, status: w.status, lock_at: w.lock_at })),
      serverNow: new Date().toISOString(),
    })
  } catch (error) {
    console.error('[nd/board]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
