'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LocalTime } from '@/components/local-time'
import { ArchivePoolButton } from '@/components/pools/archive-pool-button'
import { DeletePoolButton } from '@/components/pools/delete-pool-button'
import { MovePoolButton } from '@/components/pools/move-pool-button'
import { PoolStatusTag } from '@/components/pools/pool-status-tag'
import { RenameButton } from '@/components/rename-button'
import type { HomePool } from '@/lib/data/site-home'
import { listOf } from './list-of'

/** One pool on the home page. `Manage` opens what can be done to the pool as a whole. */
export function HomePoolRow({ pool, orgId }: { pool: HomePool; orgId: string }) {
  const [open, setOpen] = useState(false)
  const menu = useId()
  return (
    <li className="px-4 py-3 sm:px-6">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_9rem_auto]">
        <div className="col-span-2 min-w-0 md:col-span-1">
          <Link href={`/pools/${pool.id}`} className="inline-flex min-h-11 items-center break-words font-semibold text-ink underline decoration-rule-strong underline-offset-4 hover:decoration-ink md:min-h-0">
            {pool.name}
          </Link>
          <p className="text-sm text-ink-muted">{pool.figures ?? 'Could not be read just now.'}</p>
        </div>
        <div className="col-span-2 min-w-0 text-sm md:col-span-1">
          {pool.next && <p>{pool.next.text}, <LocalTime at={pool.next.at} as="weekday" /></p>}
          <p className="text-ink-muted">Run by {listOf(pool.runBy)}</p>
        </div>
        <PoolStatusTag step={pool.step} />
        <Button variant="outline" aria-label={`Manage ${pool.name}`} aria-expanded={open} aria-controls={menu} onClick={() => setOpen(!open)}>Manage</Button>
      </div>
      <div id={menu} hidden={!open} className="mt-3">
        {open && (
          <div className="flex flex-wrap gap-2">
            {pool.publicPath && (
              <Button asChild variant="outline">
                <a href={pool.publicPath} target="_blank" rel="noopener"><ExternalLink className="size-4" />See the public page</a>
              </Button>
            )}
            <RenameButton what="pool" id={pool.id} name={pool.name} />
            <MovePoolButton poolId={pool.id} poolName={pool.name} />
            {pool.status === 'completed' && <ArchivePoolButton poolId={pool.id} poolName={pool.name} archived={false} withText />}
            <DeletePoolButton poolId={pool.id} poolName={pool.name} poolType={pool.type} orgId={orgId} label="Delete" />
          </div>
        )}
      </div>
    </li>
  )
}
