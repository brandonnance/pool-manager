/**
 * @fileoverview Anonymous (signed-out) Supabase client factory
 * @module lib/supabase/anon
 *
 * @description
 * Anon key, no cookies: sees exactly what RLS allows a signed-out visitor.
 * For public pages and link-preview images, where the viewer is often a
 * crawler (iMessage, Slack) rather than a person.
 */
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

export function createAnonClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}
