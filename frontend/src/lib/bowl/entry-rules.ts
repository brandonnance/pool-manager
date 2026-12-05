// Bowl Buster: is the pool accepting entries, and what stops the commissioner opening it.
// Pure: no I/O. Imported by server code, API routes and client components.

import type { Json } from '@/types/database'
import { seedsComplete, type Seeds } from './bracket'
import type { BowlGameRow, BowlPoolRow } from './sync'

export type EntryState = 'not_open' | 'open' | 'locked'

const asSeeds = (j: Json): Partial<Seeds> =>
  j && typeof j === 'object' && !Array.isArray(j) ? (j as unknown as Partial<Seeds>) : {}

/** Locked once lock_at passes (checked first); open only when the commissioner opened it, the pool is open and a lock exists. */
export function entryState(
  pool: Pick<BowlPoolRow, 'entries_open' | 'lock_at'>,
  poolStatus: string,
  now: Date,
): EntryState {
  if (pool.lock_at && now.getTime() >= Date.parse(pool.lock_at)) return 'locked'
  if (pool.entries_open && poolStatus === 'open' && pool.lock_at) return 'open'
  return 'not_open'
}

/** Plain-language reasons entries can't be opened yet. Empty = OK to open. */
export function openEntriesBlockers(pool: BowlPoolRow, games: BowlGameRow[], now: Date): string[] {
  const blockers: string[] = []
  const bowls = games.filter(g => g.round === 'bowl' && g.included && !g.voided)

  if (bowls.length === 0) blockers.push('Sync the schedule from ESPN first.')
  for (const g of bowls) {
    if (!g.home_team || !g.away_team) {
      blockers.push(`${g.name} doesn't have both teams yet. Wait for it or drop it.`)
    }
  }

  if (!seedsComplete(asSeeds(pool.playoff_seeds))) {
    blockers.push("The playoff field isn't set yet (need all 12 seeds).")
  } else if (!pool.seeds_confirmed) {
    blockers.push('Confirm the 12 playoff seeds.')
  }

  if (!pool.lock_at || now.getTime() >= Date.parse(pool.lock_at)) {
    blockers.push('The first game has already kicked off.')
  }
  return blockers
}
