import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { RenameButton } from '@/components/rename-button'
import { MovePoolButton } from './move-pool-button'

function Line({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <li className="flex min-h-11 items-center justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="block text-ink-muted">{label}</span>
        <span className="block break-words font-semibold">{value}</span>
      </span>
      {children}
    </li>
  )
}

interface Props {
  pool: { id: string; name: string }
  /** null for a commissioner who is not in the organization and cannot read its name */
  orgName: string | null
  /** The super admin only */
  canMove: boolean
}

/** What the pool is called and where it belongs: on the Settings tab, or at the foot of a page with no tabs. */
export function PoolDetailsCard({ pool, orgName, canMove }: Props) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Name and organization</CardTitle></CardHeader>
      <CardContent className="text-sm">
        <ul className="divide-y divide-rule border-y border-rule">
          <Line label="Name" value={pool.name}><RenameButton what="pool" id={pool.id} name={pool.name} /></Line>
          {orgName && <Line label="Organization" value={orgName}>{canMove && <MovePoolButton poolId={pool.id} poolName={pool.name} />}</Line>}
        </ul>
      </CardContent>
    </Card>
  )
}
