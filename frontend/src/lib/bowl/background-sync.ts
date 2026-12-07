/**
 * The background refresh from ESPN that Bowl Buster pages start while they render: the public
 * sheet (while entries are open), a person's private-link pages (until the lock), the
 * commissioner's pool page, and, after the lock, `loadBoard` when no game is in play. Server-only.
 */
import { after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { lazySyncBowlPool } from './server'
import { shouldLazySync, type BowlPoolRow } from './sync'

/**
 * When the pool's last sync is older than `BACKGROUND_SYNC_STALE_MS`, run one after the
 * response is sent: this visitor sees the last sync, the next one sees the refresh. A pool
 * never synced is left alone (the first sync is the commissioner's button). A burst of page
 * loads makes one ESPN call (`lazySyncBowlPool` claims it first). Returns whether one was queued.
 */
export function refreshBowlPoolInBackground(pool: Pick<BowlPoolRow, 'id' | 'last_synced_at'>, now: Date = new Date()): boolean {
  if (!shouldLazySync(pool, now)) return false
  after(() => lazySyncBowlPool(createAdminClient(), pool.id))
  return true
}
