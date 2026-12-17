/**
 * Pool card shown in an organization's pool grid.
 *
 * Server-compatible (no hooks). Embeds the client-side delete and
 * archive controls, which stop propagation so the card link stays usable.
 */
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { PoolStatusTag } from '@/components/pools/pool-status-tag'
import { DeletePoolButton } from '@/components/pools/delete-pool-button'
import { ArchivePoolButton } from '@/components/pools/archive-pool-button'
import { canArchive, isArchived } from '@/lib/pools/archive'
import { checkPoolCommissioner } from '@/lib/permissions'
import { storedStep, type PoolStep } from '@/lib/pools/pool-step'

export interface OrgPoolCardPool {
  id: string
  name: string
  type: string
  status: string
  season_label: string | null
  archived_at: string | null
  pool_memberships: { id: string; user_id: string; status: string; role: string }[] | null
}

interface OrgPoolCardProps {
  pool: OrgPoolCardPool
  orgId: string
  userId: string
  isOrgAdmin: boolean
  /** Which step the pool is in (`loadPoolSteps`); from its stored status when left out */
  step?: PoolStep
}

const POOL_TYPE_LABELS: Record<string, string> = {
  squares: 'Squares',
  golf: 'Golf',
  march_madness: 'March Madness',
  nfl_desperation: 'NFL Desperation',
  bowl_buster: 'Bowl Buster',
}

export function OrgPoolCard({ pool, orgId, userId, isOrgAdmin, step }: OrgPoolCardProps) {
  const myMembership = pool.pool_memberships?.find((pm) => pm.user_id === userId)
  const poolMemberCount = pool.pool_memberships?.filter((pm) => pm.status === 'approved').length ?? 0
  const pendingCount = pool.pool_memberships?.filter((pm) => pm.status === 'pending').length ?? 0
  // Pool commissioner = explicit pool role OR org admin (implicit rights)
  const isPoolCommissioner = checkPoolCommissioner(myMembership, isOrgAdmin)
  const archived = isArchived(pool)
  const showArchiveControl = isPoolCommissioner && (archived || canArchive(pool))
  const showDeleteControl = isOrgAdmin
  const controlCount = Number(showArchiveControl) + Number(showDeleteControl)

  const poolTypeLabel = POOL_TYPE_LABELS[pool.type] ?? pool.type

  return (
    <Link href={`/pools/${pool.id}`} className="block group">
      <Card
        className={`relative h-full overflow-visible transition-colors hover:border-field ${
          archived ? 'bg-paper-shade' : ''
        }`}
      >
        {/* iPhone-style notification badge */}
        {isPoolCommissioner && pendingCount > 0 && (
          <div className="absolute -top-2 -left-2 z-10">
            <span className="flex size-6 items-center justify-center rounded-full bg-ink text-xs font-bold text-paper ring-2 ring-desk" aria-label={`${pendingCount} pending join requests`}>
              {pendingCount > 9 ? '9+' : pendingCount}
            </span>
          </div>
        )}

        {/* Archive (commissioners) and delete (org admins) controls */}
        {controlCount > 0 && (
          <div className="absolute top-3 right-3 z-10 flex items-center gap-1">
            {showArchiveControl && (
              <ArchivePoolButton poolId={pool.id} poolName={pool.name} archived={archived} />
            )}
            {showDeleteControl && (
              <DeletePoolButton
                poolId={pool.id}
                poolName={pool.name}
                poolType={pool.type}
                orgId={orgId}
              />
            )}
          </div>
        )}

        <CardHeader className="pb-2">
          <div className="flex items-start justify-between gap-2">
            <CardTitle
              className={`text-base underline-offset-4 group-hover:underline ${
                controlCount === 2 ? 'pr-16' : controlCount === 1 ? 'pr-8' : ''
              }`}
            >
              {pool.name}
            </CardTitle>
          </div>
          <CardDescription>
            {poolTypeLabel}
            {pool.season_label && ` · ${pool.season_label}`}
          </CardDescription>
        </CardHeader>

        <CardContent className="pt-0">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <span className="text-sm text-ink-muted">
              {poolMemberCount} member{poolMemberCount !== 1 ? 's' : ''}
            </span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {isPoolCommissioner ? (
                <Badge variant="secondary">Commissioner</Badge>
              ) : myMembership ? (
                <Badge
                  variant={myMembership.status === 'approved' ? 'secondary' : 'outline'}
                  className={myMembership.status === 'pending' ? 'border-dashed border-field text-ink-muted' : undefined}
                >
                  {myMembership.status === 'approved' ? 'Joined' : 'Pending'}
                </Badge>
              ) : (
                <span className="text-xs text-ink-muted">Not a member</span>
              )}
              {archived && (
                <Badge variant="outline" className="border-field text-ink-muted">Archived</Badge>
              )}
              <PoolStatusTag step={step ?? storedStep(pool.status)} />
            </div>
          </div>
        </CardContent>
      </Card>
    </Link>
  )
}
