/**
 * @route POST /api/bowl/submit
 * @auth Public: the pool's slug is all that's needed.
 *
 * Saves one Bowl Buster entry. The private link is only ever emailed, never returned, and
 * nothing about any other entry is returned. Body: `{ slug, ...SubmissionInput }`.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { submitEntry } from '@/lib/bowl/server'
import { createRateLimiter } from '@/lib/bowl/rate-limit'
import { normalizeSubmitSlug } from '@/lib/bowl/submit-slug'
import type { SubmissionInput } from '@/lib/bowl/entry-rules'
import { BLOCKED_MESSAGE } from '@/lib/bowl/submit-view'

/** The confirmation email alone may wait 8 seconds; a saved entry must not turn into a timeout. */
export const maxDuration = 30

/**
 * Best-effort per-instance throttle: attempts per IP per pool per hour. Every attempt counts
 * (each success emails a typed address, so this is also the email-abuse cap); 60 leaves room
 * for a whole office sharing one IP in the hour before kickoff.
 */
const limiter = createRateLimiter(60, 60 * 60 * 1000)

const invalid = () => NextResponse.json({ message: 'Invalid request.' }, { status: 400 })

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid()
    const { slug: rawSlug, trap, ...input } = body as Record<string, unknown>
    const slug = normalizeSubmitSlug(rawSlug)
    if (!slug) return invalid()

    // Counted before the honeypot, so a bot filling the hidden field still uses up its tries.
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
    if (limiter.limited(`${ip}:${slug}`)) {
      return NextResponse.json({ message: 'Too many tries. Wait a bit and try again.' }, { status: 429 })
    }

    // Honeypot: only a bot (or an autofill that ignored every opt-out) fills the hidden field.
    // A definite refusal, never a fake success: a real person must not think they entered.
    if (typeof trap === 'string' && trap.trim() !== '') {
      return NextResponse.json({ error: 'blocked', message: BLOCKED_MESSAGE }, { status: 400 })
    }

    const result = await submitEntry(createAdminClient(), slug, input as unknown as SubmissionInput)
    if (result.ok) {
      return NextResponse.json({ ok: true, entryName: result.entryName, emailed: result.emailed })
    }
    if (result.status === 400) return NextResponse.json({ errors: result.errors }, { status: 400 })
    return NextResponse.json({ code: result.code, message: result.message }, { status: result.status })
  } catch (error) {
    // The error only: never the request body, email, name or picks.
    console.error('[bowl/submit]', error)
    return NextResponse.json({ message: 'Something went wrong. Try again.' }, { status: 500 })
  }
}
