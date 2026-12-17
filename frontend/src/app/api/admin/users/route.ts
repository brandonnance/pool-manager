/**
 * @fileoverview Deactivate, reactivate or delete a user
 * @route POST /api/admin/users
 * @auth Super admin
 *
 * @request_body
 * - userId: string
 * - action: 'deactivate' | 'reactivate' | 'delete'
 *
 * Deleting is the database's `delete_account()`: it looks for anything attached to the account and
 * deletes the profile and the sign-in in one step, or does nothing (docs/migrations/2026-12-17-delete-account.sql).
 *
 * Deactivating: two things change together. `profiles.deactivated_at` is what the pages check, so every page
 * closes at once. The block on the sign-in itself (a Supabase Auth ban) is what stops a session
 * kept in a browser from being renewed and used against the database directly: a session already
 * open there lasts at most its access token, an hour.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { checkSuperAdmin } from '@/lib/permissions'

/** Supabase Auth has no endless ban; a hundred years is what its docs use. */
const BLOCKED = '876000h'
const ALLOWED = 'none'

const fail = (status: number, error: string) => NextResponse.json({ error }, { status })

export async function POST(request: NextRequest) {
  try {
    const session = await createClient()
    const { data: { user } } = await session.auth.getUser()
    if (!user) return fail(401, 'Sign in again, then try once more.')
    const { data: me } = await session.from('profiles').select('is_super_admin').eq('id', user.id).maybeSingle()
    if (!checkSuperAdmin(me)) return fail(403, 'Only a super admin can do this.')

    const body = await request.json().catch(() => null)
    const userId = typeof body?.userId === 'string' ? body.userId : ''
    const action = body?.action
    if (!userId || !['deactivate', 'reactivate', 'delete'].includes(action)) return fail(400, 'Unknown request')

    const admin = createAdminClient()
    const { data: person, error: readError } = await admin
      .from('profiles').select('id, is_super_admin').eq('id', userId).maybeSingle()
    if (readError) throw new Error(`profiles read: ${readError.message}`)
    if (!person) return fail(404, 'That user no longer exists.')

    const isProtected = person.id === user.id || !!person.is_super_admin
    if (action === 'delete') {
      if (isProtected) return fail(409, 'A super admin cannot be deleted.')
      const { data: answer, error } = await createAdminClient({ actor: user.id }).rpc('delete_account', { p_user_id: userId })
      if (answer === 'deleted') return NextResponse.json({ success: true })
      if (answer === 'gone') return fail(404, 'That user no longer exists.')
      if (answer === 'holds') return fail(409, 'Nothing was deleted: this account runs something or has an entry. Reload the page to see what.')
      console.error('[admin/users] delete:', error?.message ?? 'no answer')
      return fail(500, 'That did not go through. Reload the page, and try again if they are still listed.')
    }

    const deactivate = action === 'deactivate'
    if (deactivate && isProtected) return fail(409, 'A super admin cannot be deactivated.')

    const { error: signInError } = await admin.auth.admin.updateUserById(userId, { ban_duration: deactivate ? BLOCKED : ALLOWED })
    if (signInError) {
      console.error('[admin/users] sign-in:', signInError.message)
      return fail(502, 'Nothing was changed: the sign-in service did not answer. Try again.')
    }

    const { data: saved, error: saveError } = await createAdminClient({ actor: user.id })
      .from('profiles')
      .update({ deactivated_at: deactivate ? new Date().toISOString() : null })
      .eq('id', userId)
      .select('id')
      .maybeSingle()
    if (saveError || !saved) {
      console.error('[admin/users] profile:', saveError?.message ?? 'no row changed')
      // Put the sign-in back the way it was, so the two never disagree
      const { error: undoError } = await admin.auth.admin.updateUserById(userId, { ban_duration: deactivate ? ALLOWED : BLOCKED })
      if (undoError) console.error('[admin/users] undo:', undoError.message)
      return fail(500, 'That was not saved. Try again.')
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[admin/users]', error)
    return fail(500, 'That was not saved. Try again.')
  }
}
