/**
 * @fileoverview Pool Members Management Page
 * @route /pools/[id]/members
 * @auth Requires pool commissioner or org admin
 * @layout Dashboard layout with header/nav
 *
 * @description
 * Comprehensive member management for pool commissioners. Handles pending
 * approvals, member roles, invite links. Squares pools use the public-facing
 * model (participant names, no user accounts) so only commissioners are shown.
 *
 * @features
 * - View pending membership requests with approve/reject
 * - View approved members with role badges
 * - Promote members to commissioner (org admin only)
 * - Remove members from pool
 * - Generate and manage invite links
 * - Add existing org members directly to pool
 * - Squares pools: shows only commissioners (participants don't need accounts)
 *
 * @components
 * - MemberActions: Approve/reject/remove/promote buttons
 * - GenerateLinkButton: Create new invite link
 * - CopyLinkButton: Copy invite URL to clipboard
 * - DeleteLinkButton: Remove invite link
 * - AddOrgMemberButton: Add org member to pool directly
 */
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { LocalTime } from '@/components/local-time'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { MemberActions } from '@/components/members/member-actions'
import { GenerateLinkButton } from '@/components/members/generate-link-button'
import { CopyLinkButton } from '@/components/members/copy-link-button'
import { DeleteLinkButton } from '@/components/members/delete-link-button'
import { AddOrgMemberButton } from '@/components/members/add-org-member-button'
import { getPoolPermissions } from '@/lib/permissions'

/** Page props with dynamic route parameters */
interface PageProps {
  params: Promise<{ id: string }>
}

/**
 * Pool members management page component (Server Component)
 *
 * @param props.params - Contains the pool id from the URL
 * @returns Members management page with sections for pending/approved and invite links
 *
 * @data_fetching
 * - pools: Pool details with org info
 * - sq_pools: Squares config (for lock status)
 * - pool_memberships: All memberships for this pool
 * - profiles: Display names for all members
 * - join_links: Active invite links
 * - org_memberships: Org members available to add
 */
export default async function PoolMembersPage({ params }: PageProps) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return null
  }

  // Get pool
  const { data: pool } = await supabase
    .from('pools')
    .select(`
      id,
      name,
      org_id,
      status,
      type,
      organizations (name)
    `)
    .eq('id', id)
    .single()

  if (!pool) {
    notFound()
  }

  // For squares pools (any type), get the lock status
  const isSquaresPool = pool.type === 'squares'
  let isSquaresLocked = false

  if (isSquaresPool) {
    const { data: sqPool } = await supabase
      .from('sq_pools')
      .select('id, numbers_locked')
      .eq('pool_id', id)
      .single()
    isSquaresLocked = sqPool?.numbers_locked ?? false
  }

  // Get user permissions for this pool
  const {
    isSuperAdmin,
    isOrgAdmin,
    isPoolCommissioner,
  } = await getPoolPermissions(supabase, user.id, id, pool.org_id)

  if (!isPoolCommissioner) {
    notFound()
  }

  // Get all pool memberships with user profiles
  const { data: memberships } = await supabase
    .from('pool_memberships')
    .select('id, user_id, status, role, created_at, approved_at, approved_by')
    .eq('pool_id', id)
    .order('created_at', { ascending: false })

  // Get all user profiles for memberships
  const userIds = memberships?.map(m => m.user_id) ?? []
  const approverIds = memberships?.map(m => m.approved_by).filter(Boolean) as string[] ?? []
  const allUserIds = [...new Set([...userIds, ...approverIds])]

  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, display_name, is_super_admin')
    .in('id', allUserIds)

  const profileMap = new Map(profiles?.map(p => [p.id, p]) ?? [])

  // Squares pools use public-facing model — only show commissioners
  const filteredMemberships = isSquaresPool
    ? memberships?.filter(m => m.role === 'commissioner')
    : memberships

  // Count by status
  const pendingCount = filteredMemberships?.filter(m => m.status === 'pending').length ?? 0
  const approvedCount = filteredMemberships?.filter(m => m.status === 'approved').length ?? 0
  const commissionerCount = memberships?.filter(m => m.role === 'commissioner' && m.status === 'approved').length ?? 0

  // Get join links
  const { data: joinLinks } = await supabase
    .from('join_links')
    .select('id, token, expires_at, max_uses, uses, created_at')
    .eq('pool_id', id)
    .order('created_at', { ascending: false })

  // Get org members who are NOT already pool members
  const existingPoolMemberIds = new Set(memberships?.map(m => m.user_id) ?? [])

  const { data: orgMembers } = await supabase
    .from('org_memberships')
    .select('user_id, role')
    .eq('org_id', pool.org_id)

  // Filter out users already in pool and get their profiles
  const addableOrgMemberIds = orgMembers
    ?.filter(om => !existingPoolMemberIds.has(om.user_id))
    .map(om => om.user_id) ?? []

  const { data: addableProfiles } = addableOrgMemberIds.length > 0
    ? await supabase
        .from('profiles')
        .select('id, display_name')
        .in('id', addableOrgMemberIds)
    : { data: [] }

  const addableProfileMap = new Map(addableProfiles?.map(p => [p.id, p.display_name]) ?? [])

  const addableOrgMembers = orgMembers
    ?.filter(om => !existingPoolMemberIds.has(om.user_id))
    .map(om => ({
      userId: om.user_id,
      displayName: addableProfileMap.get(om.user_id) ?? null,
      role: om.role,
    }))
    .sort((a, b) => (a.displayName ?? '').localeCompare(b.displayName ?? '')) ?? []

  return (
    <div>
      <Breadcrumb className="mb-4">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/orgs">Organizations</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href={`/orgs/${pool.org_id}`}>{pool.organizations?.name}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href={`/pools/${id}`}>{pool.name}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Members</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      {/* Header */}
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isSquaresPool ? 'Manage Commissioners' : 'Manage Members'}
          </h1>
          <p className="text-ink-muted mt-1">
            {isSquaresPool ? (
              <>
                {commissionerCount} commissioner{commissionerCount !== 1 ? 's' : ''}
                <span className="text-muted-foreground ml-2">
                  (Participants don&apos;t need accounts)
                </span>
              </>
            ) : (
              <>
                {approvedCount} approved member{approvedCount !== 1 ? 's' : ''}
                {pendingCount > 0 && (
                  <span className="ml-2 text-yellow-600">
                    ({pendingCount} pending)
                  </span>
                )}
              </>
            )}
          </p>
        </div>
        {!isSquaresPool && (
          <AddOrgMemberButton poolId={id} orgMembers={addableOrgMembers} />
        )}
      </div>

      {/* Pending Requests Section - squares pools use public-facing model */}
      {!isSquaresPool && pendingCount > 0 && (
        <div className="mb-8">
          <h2 className="text-lg font-semibold text-ink mb-3 flex items-center gap-2">
            Pending Requests
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800">
              {pendingCount}
            </span>
          </h2>

          {/* Mobile Card View */}
          <div className="md:hidden space-y-3">
            {memberships?.filter(m => m.status === 'pending').map((membership) => {
              const userProfile = profileMap.get(membership.user_id)
              return (
                <div key={membership.id} className="bg-paper rounded-lg shadow p-4">
                  <div className="flex justify-between items-start mb-3">
                    <div className="font-medium text-ink">
                      {userProfile?.display_name || 'Unknown User'}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {membership.created_at
                        ? <LocalTime at={membership.created_at} as="date" />
                        : '-'}
                    </span>
                  </div>
                  <MemberActions
                    membershipId={membership.id}
                    poolId={id}
                    status={membership.status}
                    userName={userProfile?.display_name || 'this user'}
                    currentUserId={user.id}
                    memberRole={membership.role}
                    isOrgAdmin={isOrgAdmin}
                    memberId={membership.user_id}
                    poolType={pool.type}
                    isSquaresLocked={isSquaresLocked}
                    isMemberSuperAdmin={userProfile?.is_super_admin ?? false}
                    isCurrentUserSuperAdmin={isSuperAdmin}
                  />
                </div>
              )
            })}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block bg-paper rounded-lg shadow overflow-x-auto">
            <table className="min-w-full divide-y divide-rule">
              <thead className="bg-paper-shade">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                    User
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                    Requested
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="bg-paper divide-y divide-rule">
                {memberships?.filter(m => m.status === 'pending').map((membership) => {
                  const userProfile = profileMap.get(membership.user_id)
                  return (
                    <tr key={membership.id}>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm font-medium text-ink">
                          {userProfile?.display_name || 'Unknown User'}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-ink-muted">
                        {membership.created_at
                          ? <LocalTime at={membership.created_at} as="date" />
                          : '-'}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <MemberActions
                          membershipId={membership.id}
                          poolId={id}
                          status={membership.status}
                          userName={userProfile?.display_name || 'this user'}
                          currentUserId={user.id}
                          memberRole={membership.role}
                          isOrgAdmin={isOrgAdmin}
                          memberId={membership.user_id}
                          poolType={pool.type}
                          isSquaresLocked={isSquaresLocked}
                          isMemberSuperAdmin={userProfile?.is_super_admin ?? false}
                          isCurrentUserSuperAdmin={isSuperAdmin}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Approved Members Section (Commissioners for squares pools) */}
      <div>
        <h2 className="text-lg font-semibold text-ink mb-3">
          {isSquaresPool ? 'Commissioners' : 'Approved Members'}
        </h2>
        {approvedCount === 0 ? (
          <div className="text-center py-12 bg-paper rounded-lg shadow">
            <h3 className="text-lg font-medium text-ink mb-2">
              {isSquaresPool ? 'No commissioners yet' : 'No members yet'}
            </h3>
            <p className="text-ink-muted">
              {isSquaresPool
                ? 'Add org members as commissioners to help manage this pool.'
                : 'Share a join link to invite people to this pool.'}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card View */}
            <div className="md:hidden space-y-3">
              {filteredMemberships?.filter(m => m.status === 'approved').map((membership) => {
                const userProfile = profileMap.get(membership.user_id)
                const approverProfile = membership.approved_by
                  ? profileMap.get(membership.approved_by)
                  : null
                return (
                  <div key={membership.id} className="bg-paper rounded-lg shadow p-4 space-y-3">
                    <div className="flex justify-between items-start">
                      <div className="font-medium text-ink">
                        {userProfile?.display_name || 'Unknown User'}
                      </div>
                      {membership.role === 'commissioner' ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                          Commissioner
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">Member</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        Joined {membership.approved_at
                          ? <LocalTime at={membership.approved_at} as="date" />
                          : membership.created_at
                          ? <LocalTime at={membership.created_at} as="date" />
                          : '-'}
                      </span>
                      {approverProfile?.display_name && (
                        <span>by {approverProfile.display_name}</span>
                      )}
                    </div>
                    <div className="pt-2 border-t">
                      <MemberActions
                        membershipId={membership.id}
                        poolId={id}
                        status={membership.status}
                        userName={userProfile?.display_name || 'this user'}
                        currentUserId={user.id}
                        memberRole={membership.role}
                        isOrgAdmin={isOrgAdmin}
                        memberId={membership.user_id}
                        poolType={pool.type}
                        isSquaresLocked={isSquaresLocked}
                        isMemberSuperAdmin={userProfile?.is_super_admin ?? false}
                        isCurrentUserSuperAdmin={isSuperAdmin}
                      />
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block bg-paper rounded-lg shadow overflow-x-auto">
              <table className="min-w-full divide-y divide-rule">
                <thead className="bg-paper-shade">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                      User
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                      Role
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                      Joined
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                      Approved By
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-paper divide-y divide-rule">
                  {filteredMemberships?.filter(m => m.status === 'approved').map((membership) => {
                    const userProfile = profileMap.get(membership.user_id)
                    const approverProfile = membership.approved_by
                      ? profileMap.get(membership.approved_by)
                      : null
                    return (
                      <tr key={membership.id}>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="text-sm font-medium text-ink">
                            {userProfile?.display_name || 'Unknown User'}
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          {membership.role === 'commissioner' ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                              Commissioner
                            </span>
                          ) : (
                            <span className="text-sm text-ink-muted">Member</span>
                          )}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-ink-muted">
                          {membership.approved_at
                            ? <LocalTime at={membership.approved_at} as="date" />
                            : membership.created_at
                            ? <LocalTime at={membership.created_at} as="date" />
                            : '-'}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-ink-muted">
                          {approverProfile?.display_name || '-'}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <MemberActions
                            membershipId={membership.id}
                            poolId={id}
                            status={membership.status}
                            userName={userProfile?.display_name || 'this user'}
                            currentUserId={user.id}
                            memberRole={membership.role}
                            isOrgAdmin={isOrgAdmin}
                            memberId={membership.user_id}
                            poolType={pool.type}
                            isSquaresLocked={isSquaresLocked}
                            isMemberSuperAdmin={userProfile?.is_super_admin ?? false}
                            isCurrentUserSuperAdmin={isSuperAdmin}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Invite Links Section - not needed for squares pools */}
      {!isSquaresPool && (
        <div className="mt-8">
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-lg font-semibold text-ink">Invite Links</h2>
            <GenerateLinkButton poolId={id} />
          </div>

          {!joinLinks || joinLinks.length === 0 ? (
            <div className="text-center py-8 bg-paper rounded-lg shadow">
              <p className="text-ink-muted">No invite links yet. Generate one to share with others.</p>
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden space-y-3">
                {joinLinks.map((link) => {
                  const isExpired = link.expires_at && new Date(link.expires_at) < new Date()
                  const isMaxedOut = link.max_uses && (link.uses ?? 0) >= link.max_uses
                  const isActive = !isExpired && !isMaxedOut

                  return (
                    <div key={link.id} className={`bg-paper rounded-lg shadow p-4 space-y-3 ${!isActive ? 'opacity-60' : ''}`}>
                      <div>
                        <code className="text-sm text-ink-muted bg-paper-shade px-2 py-1 rounded break-all">
                          {link.token}
                        </code>
                        {!isActive && (
                          <span className="ml-2 text-xs text-destructive">
                            {isExpired ? 'Expired' : 'Max uses reached'}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>Uses: {link.uses ?? 0}{link.max_uses ? ` / ${link.max_uses}` : ''}</span>
                        <span>Expires: {link.expires_at ? <LocalTime at={link.expires_at} as="date" /> : 'Never'}</span>
                      </div>
                      <div className="flex gap-2 pt-2 border-t">
                        {isActive && (
                          <CopyLinkButton token={link.token} />
                        )}
                        <DeleteLinkButton linkId={link.id} />
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block bg-paper rounded-lg shadow overflow-x-auto">
                <table className="min-w-full divide-y divide-rule">
                  <thead className="bg-paper-shade">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                        Link
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                        Uses
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                        Expires
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-ink-muted uppercase tracking-wider">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="bg-paper divide-y divide-rule">
                    {joinLinks.map((link) => {
                      const isExpired = link.expires_at && new Date(link.expires_at) < new Date()
                      const isMaxedOut = link.max_uses && (link.uses ?? 0) >= link.max_uses
                      const isActive = !isExpired && !isMaxedOut

                      return (
                        <tr key={link.id} className={!isActive ? 'bg-paper-shade' : ''}>
                          <td className="px-6 py-4">
                            <code className="text-sm text-ink-muted bg-paper-shade px-2 py-1 rounded break-all">
                              {link.token}
                            </code>
                            {!isActive && (
                              <span className="ml-2 text-xs text-stamp">
                                {isExpired ? 'Expired' : 'Max uses reached'}
                              </span>
                            )}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-ink-muted">
                            {link.uses ?? 0}{link.max_uses ? ` / ${link.max_uses}` : ''}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-ink-muted">
                            {link.expires_at
                              ? <LocalTime at={link.expires_at} as="date" />
                              : 'Never'}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="flex gap-2">
                              {isActive && (
                                <CopyLinkButton token={link.token} />
                              )}
                              <DeleteLinkButton linkId={link.id} />
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Back to Pool */}
      <div className="mt-6">
        <Link
          href={`/pools/${id}`}
          className="text-blue-600 hover:text-blue-700 text-sm"
        >
          &larr; Back to Pool
        </Link>
      </div>
    </div>
  )
}
