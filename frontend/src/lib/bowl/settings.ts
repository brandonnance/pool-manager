// Bowl Buster commissioner settings: the pure decisions behind /api/bowl/settings and pool creation.
// No I/O; the route applies what these return.

import { earliestIncludedKickoff, type BowlGameRow, type BowlPoolRow } from './sync'

/** The college football season a pool created `now` belongs to: August or later is this year, else last year. */
export function bowlSeasonYear(now: Date): number {
  return now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1
}

export const ENTRIES_LOCKED_ERROR = "Games can't be added or dropped once entries are in."

export type SetIncludedPlan =
  | { ok: false; status: number; error: string }
  // lockAt: undefined = leave lock_at alone (commissioner override); null = no included kickoff left
  | { ok: true; lockAt: string | null | undefined }

/**
 * Decide a commissioner's include/exclude toggle. Bowl rows only (playoff rows are always in),
 * refused once any entry exists, and the lock time follows the earliest included kickoff
 * unless the commissioner has overridden it.
 */
export function planSetIncluded(args: {
  pool: Pick<BowlPoolRow, 'lock_at_override'>
  games: Array<Pick<BowlGameRow, 'id' | 'round' | 'included' | 'voided' | 'kickoff_at'>>
  gameId: string
  included: boolean
  entryCount: number
}): SetIncludedPlan {
  const game = args.games.find(g => g.id === args.gameId)
  if (!game) return { ok: false, status: 404, error: 'Game not found' }
  if (game.round !== 'bowl') return { ok: false, status: 400, error: 'Only bowl games can be included or dropped' }
  if (args.entryCount > 0) return { ok: false, status: 409, error: ENTRIES_LOCKED_ERROR }
  if (args.pool.lock_at_override) return { ok: true, lockAt: undefined }
  const after = args.games.map(g => (g.id === args.gameId ? { ...g, included: args.included } : g))
  return { ok: true, lockAt: earliestIncludedKickoff(after) }
}
