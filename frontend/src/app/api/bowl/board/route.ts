/**
 * @route GET /api/bowl/board?slug=<slug>
 * @auth Public, but only once the pool is locked.
 *
 * Every entry's picks for the leaderboard. Before the lock this answers 403 and reads no entry.
 * The payload holds entry names and picks only: never a person's name, email or token.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadBoard } from '@/lib/bowl/board'
import { errorMessage } from '@/lib/bowl/server'
import { normalizeSubmitSlug } from '@/lib/bowl/submit-slug'

export const dynamic = 'force-dynamic'
/** A live pool may wait on one ESPN refresh first (25 s claim window). */
export const maxDuration = 30

const NO_STORE = { 'Cache-Control': 'no-store' }
const reply = (body: unknown, status: number) => NextResponse.json(body, { status, headers: NO_STORE })

export async function GET(request: NextRequest) {
  const slug = normalizeSubmitSlug(request.nextUrl.searchParams.get('slug'))
  if (!slug) return reply({ error: 'not_found' }, 404)
  try {
    const result = await loadBoard(createAdminClient(), slug)
    if (!result) return reply({ error: 'not_found' }, 404)
    if (result.state === 'not_locked') return reply({ error: 'not_locked' }, 403)
    return reply({ board: result.board }, 200)
  } catch (e) {
    // A fixed phrase and the error's message: never the request URL.
    console.error('[bowl/board] could not load the board:', errorMessage(e))
    return reply({ error: 'unavailable' }, 500)
  }
}
