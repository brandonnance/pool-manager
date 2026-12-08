/**
 * @fileoverview Squares (College Football, NFL playoffs, March Madness): refresh scores from ESPN
 * @route POST /api/squares/refresh-scores  { sqPoolId }
 * @auth None. Safe to leave open: the caller chooses nothing. Scores come from
 * ESPN and winners from the scores, and the work runs at most once a minute per
 * pool however often this is called.
 *
 * @description
 * Open pool pages call this about once a minute while visible, so scores keep
 * moving without a commissioner's tab. Page loads run the same refresh on the server.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { refreshBowlSeasonScoresSafely } from '@/lib/squares/refresh-scores'
import { isUuid } from '@/lib/squares/server-auth'

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { sqPoolId?: unknown } | null
  if (!isUuid(body?.sqPoolId)) {
    return NextResponse.json({ error: 'Missing sqPoolId' }, { status: 400 })
  }

  let admin
  try {
    admin = createAdminClient()
  } catch (error) {
    console.error('Squares refresh-scores: admin client unavailable', error)
    return NextResponse.json({ reason: 'unavailable', gamesUpdated: 0, winnersUpdated: 0 })
  }

  const result = await refreshBowlSeasonScoresSafely(admin, body.sqPoolId)
  return NextResponse.json(result ?? { reason: 'error', gamesUpdated: 0, winnersUpdated: 0 })
}
