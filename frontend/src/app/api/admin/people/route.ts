/**
 * @fileoverview Find anyone on the site by name, email or entry name
 * @route POST /api/admin/people
 * @auth Super admin
 *
 * @request_body
 * - q: string, what was typed (100 letters at most)
 *
 * POST, so what was typed is in no address and no log. Who matches is in lib/pools/find-people.ts.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { findAnyone } from '@/lib/data/find-people'
import { checkSuperAdmin } from '@/lib/permissions'

const LONGEST = 100
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(request: NextRequest) {
  try {
    const session = await createClient()
    const { data: { user } } = await session.auth.getUser()
    if (!user) return reply({ error: 'Sign in again, then try once more.' }, 401)
    const { data: me } = await session.from('profiles').select('is_super_admin').eq('id', user.id).maybeSingle()
    if (!checkSuperAdmin(me)) return reply({ error: 'Only a super admin can do this.' }, 403)

    const body = await request.json().catch(() => null)
    const q = body?.q
    if (typeof q !== 'string' || q.length > LONGEST) return reply({ error: 'Type a name or an email.' }, 400)
    return reply(await findAnyone(q))
  } catch (error) {
    console.error('[admin/people]', error instanceof Error ? error.message : 'search failed')
    return reply({ error: 'The search did not work just now. Try again.' }, 500)
  }
}
