/**
 * @fileoverview Service-role Supabase client factory
 * @module lib/supabase/admin
 *
 * @description
 * Creates a Supabase client that bypasses RLS. Server-only — never import
 * from a client component. Used by route handlers and server components that
 * serve token-authenticated (non-auth-user) participants and must apply
 * visibility rules in code rather than via RLS.
 *
 * @history
 * The service key is nobody in particular, so the change history (audit_log) records nothing it
 * writes unless the caller names the signed-in person it acts for: `createAdminClient({ actor })`,
 * only after that person's own check. Never name one for a player on a private link, an ESPN sync
 * or any other write nobody asked for by hand.
 *
 * @security
 * - Uses SUPABASE_SERVICE_ROLE_KEY. Every caller is responsible for its own
 *   authorization check before reading or writing.
 */
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

/**
 * fetch that is never deduplicated by Next.js.
 *
 * During a server component render, Next.js hands back the response of an
 * identical earlier GET instead of calling the network (request memoization),
 * even if this client wrote to the same table in between. A page that syncs
 * scores and then re-reads the games would see the pre-sync rows. Passing a
 * signal is Next's documented opt-out.
 */
export function liveFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, signal: init?.signal ?? new AbortController().signal })
}

export function createAdminClient({ actor }: { actor?: string } = {}) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  // Fail with a message that names the variable: the generic supabase-js error
  // ("supabaseKey is required") is easy to misread in production logs.
  if (!url) throw new Error('createAdminClient: NEXT_PUBLIC_SUPABASE_URL is not set')
  if (!key) throw new Error('createAdminClient: SUPABASE_SERVICE_ROLE_KEY is not set in this environment')
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    // Read by the database's record_change(), which believes it only from the service key
    global: { fetch: liveFetch, ...(actor ? { headers: { 'x-acting-user': actor } } : {}) },
  })
}
