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
/**
 * The locked board only: Vercel's CDN holds this public reply for 10 seconds, so database reads
 * scale with time, not with the number of viewers. Its `Cache-Control` cannot be `no-store`:
 * Vercel caches no reply that says `no-store`, `no-cache` or `private` there, whatever the CDN
 * header says. `max-age=0, must-revalidate` keeps a browser from reusing a copy (the page's own
 * fetch asks for `no-store` as well). Nothing before the lock is ever cached: 403, 404 and 500
 * keep `no-store` and carry no CDN header.
 */
const LOCKED_BOARD = {
  'Cache-Control': 'public, max-age=0, must-revalidate',
  'Vercel-CDN-Cache-Control': 'max-age=10',
  // Entry names are often people's names: search engines are asked to leave the board out.
  'X-Robots-Tag': 'noindex',
}
const reply = (body: unknown, status: number, headers: Record<string, string> = NO_STORE) => NextResponse.json(body, { status, headers })

export async function GET(request: NextRequest) {
  const slug = normalizeSubmitSlug(request.nextUrl.searchParams.get('slug'))
  if (!slug) return reply({ error: 'not_found' }, 404)
  try {
    const result = await loadBoard(createAdminClient(), slug)
    if (!result) return reply({ error: 'not_found' }, 404)
    if (result.state === 'not_locked') return reply({ error: 'not_locked' }, 403)
    return reply({ board: result.board }, 200, LOCKED_BOARD)
  } catch (e) {
    // A fixed phrase and the error's message: never the request URL.
    console.error('[bowl/board] could not load the board:', errorMessage(e))
    return reply({ error: 'unavailable' }, 500)
  }
}
