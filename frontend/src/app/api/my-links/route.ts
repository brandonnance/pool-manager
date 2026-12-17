/**
 * @route POST /api/my-links
 * @auth Public: anyone can type an address. The links go to that address by email only.
 *
 * "Email me my links": body `{ email }`. Every readable address gets the same `{ ok: true }`, sent
 * before anything is looked up, so neither the answer nor the time it takes says whether the
 * address is in a pool.
 */
import { NextRequest, NextResponse, after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createRateLimiter } from '@/lib/bowl/rate-limit'
import { sendMyLinks } from '@/lib/my-links'

/** The lookup and the send run after the answer, inside this limit. */
export const maxDuration = 30

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_EMAIL_LENGTH = 254

/** Best effort, per server instance. The address limit counts every address alike, in a pool or not. */
const byConnection = createRateLimiter(20, 60 * 60 * 1000)
const byAddress = createRateLimiter(5, 24 * 60 * 60 * 1000)

export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null)
  const typed = body && typeof body === 'object' ? (body as { email?: unknown }).email : null
  const email = typeof typed === 'string' ? typed.trim().toLowerCase() : ''
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_RE.test(email)) {
    return NextResponse.json({ error: 'Type your email address, like pat@example.com.' }, { status: 400 })
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (byConnection.limited(ip) || byAddress.limited(email)) {
    return NextResponse.json({ error: 'That’s a lot of tries. Ask whoever runs your pool to send your link.' }, { status: 429 })
  }

  after(() => sendMyLinks(createAdminClient(), email))
  return NextResponse.json({ ok: true })
}
