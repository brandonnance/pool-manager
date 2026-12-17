/**
 * Which of four steps a pool is in: the one rule behind the pool page's strip and every status
 * tag (dashboard, organization page). Pure, client-safe.
 *
 * `pools.status` (draft, open, locked, completed) means something slightly different in each pool
 * type, so each type is read from what it actually has. Only `completed` is taken as stored.
 */
import { entryState } from '@/lib/bowl/entry-rules'
import type { BowlPoolRow } from '@/lib/bowl/sync'
import { joinWeekFor } from '@/lib/desperation/schedule'
import type { NdWeek } from '@/lib/desperation/types'

export type PoolStep = 'setup' | 'accepting' | 'playing' | 'finished'

/** In the order a pool goes through them. */
export const POOL_STEPS: readonly PoolStep[] = ['setup', 'accepting', 'playing', 'finished']

export const STEP_LABEL: Record<PoolStep, string> = {
  setup: 'Setting up',
  accepting: 'Accepting entries',
  playing: 'In progress',
  finished: 'Finished',
}

/** From the stored status alone: golf (whose status is worked out when it is stored), and any pool whose details can't be read. */
export function storedStep(status: string): PoolStep {
  if (status === 'completed') return 'finished'
  if (status === 'locked') return 'playing'
  return status === 'open' ? 'accepting' : 'setup'
}

/** Names go on the grid from the start, so the first one is what opens it. */
export function squaresStep(pool: { status: string; numbersLocked: boolean; hasNames: boolean }): PoolStep {
  if (pool.status === 'completed') return 'finished'
  if (pool.numbersLocked) return 'playing'
  return pool.hasNames ? 'accepting' : 'setup'
}

/** Closed before the lock reads as setting up: nobody can enter, so it must not say it takes entries. */
export function bowlStep(bowl: Pick<BowlPoolRow, 'entries_open' | 'lock_at'>, status: string, now: Date): PoolStep {
  if (status === 'completed') return 'finished'
  const state = entryState(bowl, status, now)
  return state === 'locked' ? 'playing' : state === 'open' ? 'accepting' : 'setup'
}

/** In progress once Week 1 can't be joined any more, even in a pool that still takes late players. */
export function desperationStep(status: string, weeks: NdWeek[], now: Date): PoolStep {
  if (status === 'completed') return 'finished'
  if (status !== 'open' || weeks.length === 0) return 'setup'
  return joinWeekFor(weeks, now) === 1 ? 'accepting' : 'playing'
}

/** The draw is what ends sign-ups. (The stored status only turns 'open' after it.) */
export function drawStep(pool: { status: string; drawCompleted: boolean; hasEntries: boolean }): PoolStep {
  if (pool.status === 'completed') return 'finished'
  if (pool.drawCompleted) return 'playing'
  return pool.hasEntries ? 'accepting' : 'setup'
}
