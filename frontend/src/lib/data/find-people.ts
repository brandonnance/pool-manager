/**
 * Everyone on the site, for the super admin's "Find anyone" box: players in every pool, names on the
 * squares grids, and accounts. `lib/pools/find-people.ts` decides who matches.
 *
 * Uses the service-role client and returns email addresses, so call it ONLY after checking that the
 * viewer is a super admin. It names its columns: no private link, pick or score is read. Every list is
 * read in full or the search fails, so a short result never looks like everyone.
 */
import { createAdminClient } from '@/lib/supabase/admin'
import { confirmationStatus } from '@/lib/bowl/emails'
import { readAll } from '@/lib/desperation/read'
import { findPeople, MIN_LETTERS, type Found, type PersonRow, type Place } from '@/lib/pools/find-people'

interface PoolRef { id: string; name: string; archived_at: string | null }

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A line for a pool. `person` is the id its list knows them by. */
function inPool(pool: PoolRef, detail: string, over: Partial<Place> & { person?: string } = {}): Place {
  const { person, ...rest } = over
  return {
    key: `${pool.id} ${detail}`, title: pool.name, detail, archived: pool.archived_at !== null,
    href: person ? `/pools/${pool.id}?tab=entries&person=${person}` : `/pools/${pool.id}`,
    openedAt: null, emailedAt: null, problem: null, ...rest,
  }
}

/** "2 entries: Thunder, Lightning"; a pool whose entries have no names gets the count alone. */
const entriesOf = (names: Array<string | null>) => {
  const named = names.filter(Boolean)
  return `${count(names.length, 'entry', 'entries')}${named.length ? `: ${named.join(', ')}` : ''}`
}

/** The rows of one person in one pool, together. */
function together<T>(rows: T[], keyOf: (row: T) => Array<string | null>): T[][] {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const key = keyOf(row).map((part) => (part ?? '').trim().toLowerCase()).join('\n')
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  return [...groups.values()]
}

const LINK_OFF = 'Their link is turned off.'

type Page<T> = Parameters<typeof readAll<T>>[0]
/** `readAll`, naming the list that failed. */
async function all<T>(table: string, page: Page<T>): Promise<T[]> {
  try {
    return await readAll<T>(page)
  } catch (e) {
    throw new Error(`${table}: ${e instanceof Error ? e.message : 'could not be read'}`)
  }
}

export async function findAnyone(typed: string): Promise<Found> {
  if (typed.trim().length < MIN_LETTERS) return { people: [], more: 0 }
  const admin = createAdminClient()
  const exact = { count: 'exact' } as const

  const [bowl, desperation, squares, draw, golf, accounts, orgRoles, poolRoles] = await Promise.all([
    all('bowl_entrants', (from, to) => admin.from('bowl_entrants')
      .select('id, name, email, active, confirmation_sent_at, confirmation_error, last_seen_at, bowl_pools!inner(pools!inner(id, name, archived_at)), bowl_entries(entry_name)', exact)
      .order('id').range(from, to)),
    all('nd_entries', (from, to) => admin.from('nd_entries')
      .select('id, display_name, email, active, invite_sent_at, last_seen_at, nd_pools!inner(pools!inner(id, name, archived_at))', exact)
      .order('id').range(from, to)),
    all('sq_squares', (from, to) => admin.from('sq_squares')
      .select('id, participant_name, verified, sq_pools!inner(pools!inner(id, name, archived_at))', exact)
      .not('participant_name', 'is', null).order('id').range(from, to)),
    all('mm_entries', (from, to) => admin.from('mm_entries')
      .select('id, display_name, email, mm_pools!inner(pools!inner(id, name, archived_at))', exact)
      .order('id').range(from, to)),
    all('gp_entries', (from, to) => admin.from('gp_entries')
      .select('id, participant_name, participant_email, entry_name, pools!inner(id, name, archived_at)', exact)
      .order('id').range(from, to)),
    all('profiles', (from, to) => admin.from('profiles')
      .select('id, display_name, email, is_super_admin, deactivated_at', exact).order('id').range(from, to)),
    all('org_memberships', (from, to) => admin.from('org_memberships')
      .select('id, user_id, role, organizations!inner(id, name)', exact).order('id').range(from, to)),
    all('pool_memberships', (from, to) => admin.from('pool_memberships')
      .select('id, user_id, pools!inner(id, name, archived_at)', exact)
      .eq('role', 'commissioner').eq('status', 'approved').order('id').range(from, to)),
  ])

  const rows: PersonRow[] = []

  for (const e of bowl) {
    const entries = e.bowl_entries.map((x) => x.entry_name)
    rows.push({
      name: e.name, email: e.email, also: entries,
      place: inPool(e.bowl_pools.pools, entriesOf(entries), {
        person: e.id, openedAt: e.last_seen_at, emailedAt: e.confirmation_sent_at,
        problem: !e.active ? LINK_OFF : confirmationStatus(e) === 'sent' ? null : 'The email with their link did not go out.',
      }),
    })
  }

  for (const e of desperation) {
    rows.push({
      name: e.display_name, email: e.email, also: [],
      place: inPool(e.nd_pools.pools, 'Player', {
        person: e.id, openedAt: e.last_seen_at, emailedAt: e.invite_sent_at,
        problem: !e.active ? LINK_OFF : !e.invite_sent_at && !e.last_seen_at ? 'Never emailed their link.' : null,
      }),
    })
  }

  // One line for each name on each grid, however it is typed there
  for (const own of together(squares, (s) => [s.sq_pools.pools.id, s.participant_name])) {
    const open = own.filter((s) => !s.verified).length
    rows.push({
      name: own[0].participant_name, email: null, also: [],
      place: inPool(own[0].sq_pools.pools, `${count(own.length, 'square')}${open ? `, ${open === own.length ? '' : `${open} `}not verified` : ''}`, { person: own[0].id }),
    })
  }

  for (const own of together(draw, (e) => [e.mm_pools.pools.id, e.email, e.display_name])) {
    rows.push({ name: own[0].display_name, email: own[0].email, also: [], place: { ...inPool(own[0].mm_pools.pools, entriesOf(own.map(() => null))), key: own[0].id } })
  }
  for (const own of together(golf, (e) => [e.pools.id, e.participant_email, e.participant_name])) {
    const entries = own.map((e) => e.entry_name)
    rows.push({
      name: own[0].participant_name, email: own[0].participant_email, also: entries.filter((n) => n !== null),
      place: { ...inPool(own[0].pools, entriesOf(entries)), key: own[0].id },
    })
  }

  for (const a of accounts) {
    const add = (place: Place) => rows.push({ name: a.display_name, email: a.email, also: [], place })
    const plain = { archived: false, openedAt: null, emailedAt: null, problem: null }
    add({ ...plain, key: a.id, title: 'Account', detail: a.deactivated_at ? 'Deactivated' : a.is_super_admin ? 'Super admin' : 'Can sign in', href: '/admin/users' })
    for (const m of orgRoles.filter((o) => o.user_id === a.id)) {
      add({ ...plain, key: m.id, title: m.organizations.name, detail: m.role === 'admin' ? 'Organization admin' : 'Organization member', href: `/orgs/${m.organizations.id}/members` })
    }
    for (const m of poolRoles.filter((p) => p.user_id === a.id)) {
      add({ ...inPool(m.pools, 'Runs this pool'), href: `/pools/${m.pools.id}?tab=settings` })
    }
  }

  return findPeople(rows, typed)
}
