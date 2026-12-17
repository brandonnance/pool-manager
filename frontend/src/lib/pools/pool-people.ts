/**
 * Who runs a pool: the list on the Settings tab, and what the viewer may change about it. The database
 * holds the same rules (`guard_pool_membership_role` and the row rules); this decides what to show.
 * Pure, client-safe.
 */

const NO_ACCOUNT_TYPES = ['squares', 'bowl_buster', 'nfl_desperation']

/** Players of these pools have no account, so a pool membership only ever means running the pool. */
export function playersNeedNoAccount(poolType: string): boolean {
  return NO_ACCOUNT_TYPES.includes(poolType)
}

export interface PeopleRows {
  memberships: Array<{ id: string; user_id: string; role: string; status: string }>
  orgMembers: Array<{ user_id: string; role: string }>
  profiles: Array<{ id: string; display_name: string | null; is_super_admin: boolean | null }>
  invites: Array<{ id: string; token: string; expires_at: string | null; max_uses: number | null; uses: number | null }>
}

export interface Viewer {
  id: string
  isOrgAdmin: boolean
  isSuperAdmin: boolean
}

export interface PoolPeople {
  /** The pool's commissioners and the organization's admins, who run every pool in it. The viewer first, then by name. */
  run: Array<{ userId: string; name: string; you: boolean; orgAdmin: boolean; membershipId: string | null; canRemove: boolean }>
  /** Opened an invite and waits for a yes */
  asked: Array<{ membershipId: string; name: string }>
  /** In the organization, or a plain member of the pool, and not running it */
  canAdd: Array<{ userId: string; name: string; membershipId: string | null }>
  /** Invite links that still work */
  invites: Array<{ id: string; token: string; expiresAt: string | null }>
  /** Only an organization admin chooses commissioners */
  canChange: boolean
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)

export function poolPeople({ memberships, orgMembers, profiles, invites }: PeopleRows, viewer: Viewer, now: Date): PoolPeople {
  const profile = new Map(profiles.map((p) => [p.id, p]))
  const name = (id: string) => profile.get(id)?.display_name?.trim() || 'No name given'
  const membership = new Map(memberships.map((m) => [m.user_id, m]))
  const admins = new Set(orgMembers.filter((m) => m.role === 'admin').map((m) => m.user_id))
  // A row still waiting grants nothing, whatever role it carries
  const commissioners = memberships.filter((m) => m.role === 'commissioner' && m.status === 'approved').map((m) => m.user_id)
  const running = new Set([...admins, ...commissioners])
  const waiting = memberships.filter((m) => m.status === 'pending' && !running.has(m.user_id))

  const run = [...running].map((id) => ({
    userId: id,
    name: name(id),
    you: id === viewer.id,
    orgAdmin: admins.has(id),
    membershipId: membership.get(id)?.id ?? null,
    // Taking the membership from an organization admin would change nothing: they run the pool without it
    canRemove: viewer.isOrgAdmin && !admins.has(id) && (viewer.isSuperAdmin || !profile.get(id)?.is_super_admin),
  })).sort((a, b) => Number(b.you) - Number(a.you) || byName(a, b))

  if (!viewer.isOrgAdmin) return { run, asked: [], canAdd: [], invites: [], canChange: false }

  const others = new Set([...orgMembers, ...memberships].map((m) => m.user_id))
  const asking = new Set(waiting.map((m) => m.user_id))
  return {
    run,
    asked: waiting.map((m) => ({ membershipId: m.id, name: name(m.user_id) })).sort(byName),
    canAdd: [...others].filter((id) => !running.has(id) && !asking.has(id))
      .map((id) => ({ userId: id, name: name(id), membershipId: membership.get(id)?.id ?? null })).sort(byName),
    invites: invites
      .filter((i) => (!i.expires_at || Date.parse(i.expires_at) > now.getTime()) && (i.max_uses === null || (i.uses ?? 0) < i.max_uses))
      .map((i) => ({ id: i.id, token: i.token, expiresAt: i.expires_at })),
    canChange: true,
  }
}
