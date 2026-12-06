/**
 * @route POST /api/bowl/entry
 * @auth The entrant's private token (the credential), with the pool's slug.
 *
 * Saves a re-pick or an edit to one of the token holder's own entries before the lock.
 * Body: `{ slug, token, entryId, action: 'repick', picks, version }` or
 * `{ slug, token, entryId, action: 'edit', entryName, tiebreaker, bowlPicks, bracket, version }`.
 * Replies carry no token: `200 { ok }`, `400 { errors }`, `404 | 409 { code, message }`, `429`, `500`.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { saveEntry } from '@/lib/bowl/entry-save'
import { createRateLimiter } from '@/lib/bowl/rate-limit'
import { normalizeSubmitSlug } from '@/lib/bowl/submit-slug'

/** Best-effort per-instance throttle: tries per IP per pool per hour. */
const limiter = createRateLimiter(120, 60 * 60 * 1000)

const invalid = () => NextResponse.json({ message: 'Invalid request.' }, { status: 400 })

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid()
    const { slug: rawSlug, token, ...rest } = body as Record<string, unknown>
    const slug = normalizeSubmitSlug(rawSlug)
    if (!slug || typeof token !== 'string') return invalid()

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
    if (limiter.limited(`${ip}:${slug}`)) {
      return NextResponse.json({ message: 'Too many tries. Wait a bit and try again.' }, { status: 429 })
    }

    const result = await saveEntry(createAdminClient(), slug, token, rest)
    if (result.ok) return NextResponse.json({ ok: true })
    if (result.status === 400) return NextResponse.json({ errors: result.errors }, { status: 400 })
    return NextResponse.json({ code: result.code, message: result.message }, { status: result.status })
  } catch (error) {
    // The error only: never the request body, token or picks.
    console.error('[bowl/entry]', error)
    return NextResponse.json({ message: 'Something went wrong. Try again.' }, { status: 500 })
  }
}
