/**
 * @fileoverview Main Dashboard Page
 * @route /dashboard
 * @auth Requires authentication
 * @layout Dashboard layout with header/nav
 *
 * @description
 * The main landing page after login. Displays an overview of user's
 * organizations and pools, grouped by organization. Shows quick stats
 * and allows navigation to specific pools or orgs.
 *
 * A super admin gets the home page for the whole site instead (components/site-home).
 *
 * @features
 * - Quick stats: org count, active pools, total pools
 * - Pools grouped by organization with role badges
 * - Discoverable pools (open_to_org) shown with "Join" badge
 * - Pending member counts for commissioners
 * - Someone in no organization is told where they already play (NoOrganization)
 * - Links to org and pool detail pages
 *
 * @pool_visibility
 * - Shows pools user is a member of
 * - Shows every pool of an organization the user is an admin of: an org admin runs them all
 * - Shows discoverable pools in user's orgs they haven't joined
 * - Archived pools (pools.archived_at set) are hidden; see org page "Show archived"
 * - Pending counts shown for pools user can manage
 *
 * @components
 * - NoOrganization: what a person in no organization sees
 */
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { Card, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { PoolStatusTag } from '@/components/pools/pool-status-tag'
import { Button } from '@/components/ui/button'
import { NoOrganization } from '@/components/pools/no-organization'
import { SiteHome } from '@/components/site-home/site-home'
import { getPlayerPools } from '@/lib/data/player-pools'
import { getSiteHome } from '@/lib/data/site-home'
import { isArchived } from '@/lib/pools/archive'
import { loadPoolSteps } from '@/lib/pools/load-steps'
import { storedStep, type PoolStep } from '@/lib/pools/pool-step'

/**
 * Dashboard page component (Server Component)
 *
 * @returns Dashboard with org/pool overview and stats
 *
 * @data_fetching
 * - org_memberships: User's orgs with roles
 * - pool_memberships: User's pools with membership status
 * - pools: Every pool of the orgs the user is an admin of, and discoverable pools in their other orgs
 * - pool_memberships (pending): Pending counts for managed pools
 * - loadPoolSteps: which step each pool is in, for its status tag
 */
export default async function DashboardPage() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()

  // Checked before anything is read: getSiteHome reads every pool on the site
  const { data: profile } = await supabase.from('profiles').select('is_super_admin').eq('id', user!.id).maybeSingle()
  if (profile?.is_super_admin === true) {
    const now = new Date()
    return <SiteHome home={await getSiteHome(user!.id, now)} now={now.toISOString()} />
  }

  // Get user's organizations (via org_memberships)
  const { data: orgMemberships } = await supabase
    .from('org_memberships')
    .select(`
      role,
      org_id,
      organizations (
        id,
        name
      )
    `)
    .eq('user_id', user!.id)

  // Get user's pool memberships with org info and role
  const { data: poolMemberships } = await supabase
    .from('pool_memberships')
    .select(`
      status,
      role,
      pool_id,
      pools (
        id,
        name,
        type,
        status,
        season_label,
        visibility,
        archived_at,
        org_id,
        organizations (
          id,
          name
        )
      )
    `)
    .eq('user_id', user!.id)

  // Archived pools never appear on the dashboard; the org page's "Show archived" lists them.
  const visiblePoolMemberships = poolMemberships?.filter(pm => !pm.pools || !isArchived(pm.pools)) || []

  const userPoolIds = poolMemberships?.map(pm => pm.pool_id) || []

  // An org admin runs every pool in the organization, on the pool's own list or not
  const adminOrgIds = orgMemberships
    ?.filter(m => m.role === 'admin')
    .map(m => m.org_id) || []
  const { data: adminOrgPools } = adminOrgIds.length > 0
    ? await supabase
        .from('pools')
        .select('id, name, type, status, season_label, visibility, archived_at, org_id')
        .in('org_id', adminOrgIds)
        .is('archived_at', null)
    : { data: [] }
  const runPools = (adminOrgPools ?? []).filter(p => !userPoolIds.includes(p.id))

  // Get discoverable pools in the user's other orgs that they haven't joined
  const otherOrgIds = orgMemberships?.filter(m => m.role !== 'admin').map(m => m.org_id) || []

  const { data: discoverablePools } = otherOrgIds.length > 0
    ? await supabase
        .from('pools')
        .select(`
          id,
          name,
          type,
          status,
          season_label,
          visibility,
          archived_at,
          org_id,
          organizations (
            id,
            name
          )
        `)
        .in('org_id', otherOrgIds)
        .eq('visibility', 'open_to_org')
        .in('status', ['open', 'draft'])
        .is('archived_at', null)
        .not('id', 'in', userPoolIds.length > 0 ? `(${userPoolIds.join(',')})` : '(00000000-0000-0000-0000-000000000000)')
    : { data: [] }

  // Which step each pool is in: the stored status alone can say something else
  const steps = await loadPoolSteps(supabase, [
    ...visiblePoolMemberships.flatMap(pm => (pm.pools ? [pm.pools] : [])),
    ...runPools,
    ...(discoverablePools ?? []),
  ])
  const stepOf = (pool: { id: string; status: string }): PoolStep => steps.get(pool.id) ?? storedStep(pool.status)

  // Build orgs map with role info
  const orgsMap = new Map<string, { id: string; name: string; role: string }>()
  orgMemberships?.forEach(m => {
    if (m.organizations) {
      orgsMap.set(m.org_id, {
        id: m.organizations.id,
        name: m.organizations.name,
        role: m.role
      })
    }
  })

  // Get pending counts for pools user can manage
  const { data: pendingCounts } = await supabase
    .from('pool_memberships')
    .select('pool_id')
    .eq('status', 'pending')

  // Build a map of pool_id -> pending count
  const pendingCountMap = new Map<string, number>()
  pendingCounts?.forEach(pc => {
    const current = pendingCountMap.get(pc.pool_id) || 0
    pendingCountMap.set(pc.pool_id, current + 1)
  })

  // Group pools by org
  interface PoolInfo {
    id: string
    name: string
    step: PoolStep
    season_label: string | null
    membership_status: 'approved' | 'pending' | 'discoverable'
    pending_count?: number
    is_commissioner?: boolean
  }

  interface OrgWithPools {
    id: string
    name: string
    role: string
    pools: PoolInfo[]
  }

  const orgPoolsMap = new Map<string, OrgWithPools>()

  // Initialize with all orgs user belongs to
  orgsMap.forEach((org, orgId) => {
    orgPoolsMap.set(orgId, {
      id: org.id,
      name: org.name,
      role: org.role,
      pools: []
    })
  })

  // Add user's joined pools
  visiblePoolMemberships.forEach(pm => {
    if (pm.pools && pm.pools.org_id) {
      const orgId = pm.pools.org_id
      let orgData = orgPoolsMap.get(orgId)

      // If user has a pool in an org they're not explicitly a member of, add the org
      if (!orgData && pm.pools.organizations) {
        orgData = {
          id: pm.pools.organizations.id,
          name: pm.pools.organizations.name,
          role: 'member',
          pools: []
        }
        orgPoolsMap.set(orgId, orgData)
      }

      if (orgData) {
        // Check if user can manage this pool (commissioner or org admin)
        const isCommissioner = pm.role === 'commissioner' || adminOrgIds.includes(orgId)
        const pendingCount = isCommissioner ? (pendingCountMap.get(pm.pools.id) || 0) : undefined

        orgData.pools.push({
          id: pm.pools.id,
          name: pm.pools.name,
          step: stepOf(pm.pools),
          season_label: pm.pools.season_label,
          membership_status: pm.status as 'approved' | 'pending',
          pending_count: pendingCount,
          is_commissioner: isCommissioner,
        })
      }
    }
  })

  // Add the pools the user runs as an org admin
  runPools.forEach(pool => {
    orgPoolsMap.get(pool.org_id)?.pools.push({
      id: pool.id,
      name: pool.name,
      step: stepOf(pool),
      season_label: pool.season_label,
      membership_status: 'approved',
      pending_count: pendingCountMap.get(pool.id) || 0,
      is_commissioner: true,
    })
  })

  // Add discoverable pools
  discoverablePools?.forEach(pool => {
    const orgData = orgPoolsMap.get(pool.org_id)
    if (orgData) {
      // Check if not already in the list
      const exists = orgData.pools.some(p => p.id === pool.id)
      if (!exists) {
        orgData.pools.push({
          id: pool.id,
          name: pool.name,
          step: stepOf(pool),
          season_label: pool.season_label,
          membership_status: 'discoverable',
        })
      }
    }
  })

  // Convert to array and sort
  const orgsWithPools = Array.from(orgPoolsMap.values())
    .sort((a, b) => a.name.localeCompare(b.name))

  // Calculate stats
  const ownPools = orgsWithPools.flatMap(org => org.pools).filter(p => p.membership_status === 'approved')
  const totalPools = ownPools.length
  const activePools = ownPools.filter(p => p.step === 'accepting').length
  const discoverableCount = discoverablePools?.length || 0

  // In no organization: most likely a player, known only by the email they entered with
  const playerPools = orgsWithPools.length === 0 && user?.email && user.email_confirmed_at
    ? await getPlayerPools(user.email)
    : []

  return (
    <div className="space-y-8">
      {/* Masthead with a one-line tally instead of stat tiles */}
      <div className="border-b border-rule pb-4">
        <h1 className="font-display text-5xl leading-none">Your pools</h1>
        {orgsWithPools.length > 0 && <p className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-ink-muted">
          <span><span className="numeral text-2xl text-ink">{activePools}</span> accepting entries</span>
          <span><span className="numeral text-2xl text-ink">{totalPools}</span> total</span>
          <span>
            <span className="numeral text-2xl text-ink">{orgsWithPools.length}</span>{' '}
            organization{orgsWithPools.length !== 1 ? 's' : ''}
          </span>
          {discoverableCount > 0 && (
            <span className="font-semibold text-ledger">+{discoverableCount} open to join</span>
          )}
        </p>}
      </div>

      {/* Pools grouped by Organization */}
      {orgsWithPools.length === 0 ? (
        <NoOrganization pools={playerPools} email={user?.email ?? ''} />
      ) : (
        orgsWithPools.map((org) => (
          <Card key={org.id} className="gap-0 overflow-hidden py-0">
            <CardHeader className="flex flex-row items-center justify-between border-b border-rule bg-paper-shade py-4 [.border-b]:pb-4">
              <div className="flex items-center gap-3">
                <Link href={`/orgs/${org.id}`} className="text-lg font-bold text-ink underline-offset-4 hover:underline">
                  {org.name}
                </Link>
                <Badge variant={org.role === 'admin' ? 'default' : 'secondary'}>
                  {org.role}
                </Badge>
              </div>
              {org.role === 'admin' && (
                <Button variant="ghost" size="sm" asChild>
                  <Link href={`/orgs/${org.id}`}>Manage</Link>
                </Button>
              )}
            </CardHeader>
            <div className="divide-y divide-rule">
              {org.pools.length === 0 ? (
                <div className="px-6 py-6 text-center text-muted-foreground text-sm">
                  No pools in this organization yet.
                </div>
              ) : (
                org.pools.map((pool) => (
                  <Link
                    key={pool.id}
                    href={`/pools/${pool.id}`}
                    className="block px-6 py-4 transition-colors hover:bg-paper-shade"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <div>
                        <div className="font-semibold text-ink">{pool.name}</div>
                        {pool.season_label && (
                          <div className="text-sm text-muted-foreground">{pool.season_label}</div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        {pool.pending_count !== undefined && pool.pending_count > 0 && (
                          <Badge variant="outline" className="border-ink bg-hl-orange text-ink">
                            {pool.pending_count} pending
                          </Badge>
                        )}
                        {pool.membership_status === 'discoverable' && (
                          <Badge>Join</Badge>
                        )}
                        {pool.membership_status === 'pending' && (
                          <Badge variant="outline" className="border-dashed border-field text-ink-muted">Request pending</Badge>
                        )}
                        <PoolStatusTag step={pool.step} />
                      </div>
                    </div>
                  </Link>
                ))
              )}
            </div>
          </Card>
        ))
      )}
    </div>
  )
}
