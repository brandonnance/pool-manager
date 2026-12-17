/**
 * What each button on the status strip does. Browser only. Every write goes where that pool type's
 * writes already go, so the server's own checks (who may, and whether it is time) still decide.
 */
import { createClient } from '@/lib/supabase/client'
import { lockNumbers } from '@/lib/squares/pool-controls'
import type { StatusActionKind } from './status-view'

export interface StatusTarget {
  poolId: string
  poolType: string
  /** The pool's row in its own type's table: sq_pools.id, bowl_pools.id, nd_pools.id, mm_pools.id */
  typeId: string
}

/** Said once it worked. */
export const DONE: Record<StatusActionKind, string> = {
  lock: 'The numbers are locked',
  open: 'Entries are open',
  reopen: 'Entries are open',
  close: 'Entries are closed',
  draw: 'The draw is done',
  finish: 'The pool is finished',
  archive: 'Archived',
  unarchive: 'It is back on your dashboard',
}

async function post(url: string, body: object): Promise<void> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('That did not go through. Check your connection and try again.') })
  if (res.ok) return
  const data = await res.json().catch(() => ({}))
  throw new Error(data?.error ?? 'That did not go through. Try again.')
}

async function updatePool(poolId: string, patch: { status: 'completed' } | { archived_at: string | null }): Promise<void> {
  const { data, error } = await createClient().from('pools').update(patch).eq('id', poolId).select('id')
  if (error) throw new Error(error.message)
  // The database answers a write it did not allow with no rows and no error
  if (!data?.length) throw new Error('Nothing was changed. Reload the page and try again.')
}

const bowl = (id: string, action: string) => post('/api/bowl/settings', { bowlPoolId: id, action })
const desperation = (id: string, patch: object) => post('/api/desperation/settings', { ndPoolId: id, ...patch })

/** Carries out one button. Throws with words for the commissioner when it did not work. */
export async function runStatusAction(kind: StatusActionKind, { poolId, poolType, typeId }: StatusTarget): Promise<void> {
  const isBowl = poolType === 'bowl_buster'
  switch (kind) {
    case 'lock': {
      const result = await lockNumbers(createClient(), { sqPoolId: typeId, poolId })
      if (!result.ok) throw new Error(result.error)
      return
    }
    case 'open': return isBowl ? bowl(typeId, 'open_entries') : desperation(typeId, { pool_status: 'open' })
    case 'reopen': return desperation(typeId, { self_join_enabled: true })
    case 'close': return isBowl ? bowl(typeId, 'close_entries') : desperation(typeId, { self_join_enabled: false })
    case 'draw': return post('/api/madness/draw', { mmPoolId: typeId })
    case 'finish':
      if (isBowl) return bowl(typeId, 'finish_pool')
      if (poolType === 'nfl_desperation') return desperation(typeId, { pool_status: 'completed' })
      return updatePool(poolId, { status: 'completed' })
    case 'archive': return updatePool(poolId, { archived_at: new Date().toISOString() })
    case 'unarchive': return updatePool(poolId, { archived_at: null })
  }
}
