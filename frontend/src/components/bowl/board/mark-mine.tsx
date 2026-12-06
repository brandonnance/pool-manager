'use client'

import { useEffect } from 'react'
import { markEntriesMine } from './use-my-entries'

/**
 * On the private page after the lock: marks this person's entries as "yours" on this device, so
 * the leaderboard highlights them. Adds to the ids already marked; renders nothing.
 */
export function MarkMine({ slug, entryIds }: { slug: string; entryIds: string[] }): null {
  const ids = entryIds.join(',')
  useEffect(() => {
    markEntriesMine(slug, ids ? ids.split(',') : [])
  }, [slug, ids])
  return null
}
