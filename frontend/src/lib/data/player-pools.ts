/**
 * Which pools a person plays in without an account. Bowl Buster and Desperation players are known
 * only by their email, so someone who signs up anyway has nothing on their dashboard: this is how
 * the dashboard can still tell them where they are playing.
 *
 * Server only (the entry tables are closed to the browser). The caller passes an email the person
 * has confirmed is theirs. It never reads or returns a private link: those go out by email alone.
 */
import { createAdminClient } from '@/lib/supabase/admin'

export interface PlayerPool {
  id: string
  name: string
  /** The pool's public page. */
  href: string
}

type Named = { id: string; name: string; archived_at: string | null } | null

export async function getPlayerPools(confirmedEmail: string): Promise<PlayerPool[]> {
  const email = confirmedEmail.trim().toLowerCase()
  if (!email) return []
  try {
    const admin = createAdminClient()
    const [bowl, desperation] = await Promise.all([
      admin.from('bowl_entrants').select('bowl_pools(public_slug, pools(id, name, archived_at))').eq('email', email).eq('active', true),
      admin.from('nd_entries').select('nd_pools(public_slug, pools(id, name, archived_at))').eq('email', email).eq('active', true),
    ])
    if (bowl.error) console.error('[player-pools] bowl_entrants:', bowl.error.message)
    if (desperation.error) console.error('[player-pools] nd_entries:', desperation.error.message)

    const found = (base: string, slug: string | null | undefined, pool: Named | undefined): PlayerPool[] =>
      slug && pool && !pool.archived_at ? [{ id: pool.id, name: pool.name, href: `${base}/${slug}` }] : []
    return [
      ...(bowl.data ?? []).flatMap((r) => found('/bowls', r.bowl_pools?.public_slug, r.bowl_pools?.pools)),
      ...(desperation.data ?? []).flatMap((r) => found('/desperation', r.nd_pools?.public_slug, r.nd_pools?.pools)),
    ].sort((a, b) => a.name.localeCompare(b.name))
  } catch (error) {
    console.error('[player-pools]', error)
    return []
  }
}
