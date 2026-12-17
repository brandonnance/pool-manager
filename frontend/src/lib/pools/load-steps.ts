/**
 * Which step each pool in a list is in (dashboard, organization page), by the rule in
 * `pool-step.ts`. A pool whose details can't be read shows its stored status.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { NdWeek } from '@/lib/desperation/types'
import { bowlStep, desperationStep, drawStep, squaresStep, storedStep, type PoolStep } from './pool-step'

type Client = SupabaseClient<Database>

export async function loadPoolSteps(
  supabase: Client,
  pools: Array<{ id: string; type: string; status: string }>,
  now: Date = new Date(),
): Promise<Map<string, PoolStep>> {
  const steps = new Map(pools.map((p) => [p.id, storedStep(p.status)]))
  const statusOf = new Map(pools.map((p) => [p.id, p.status]))
  // A finished pool is finished, so nothing more is asked about it
  const idsOf = (type: string) => pools.filter((p) => p.type === type && p.status !== 'completed').map((p) => p.id)
  const bowlIds = idsOf('bowl_buster')
  const ndIds = idsOf('nfl_desperation')
  const squaresIds = idsOf('squares')
  const drawIds = idsOf('march_madness')

  const [bowls, desperations, squares, draws] = await Promise.all([
    bowlIds.length > 0 ? supabase.from('bowl_pools').select('pool_id, entries_open, lock_at').in('pool_id', bowlIds) : null,
    ndIds.length > 0 ? supabase.from('nd_pools').select('pool_id, season_year').in('pool_id', ndIds) : null,
    squaresIds.length > 0 ? supabase.from('sq_pools').select('id, pool_id, numbers_locked').in('pool_id', squaresIds) : null,
    drawIds.length > 0 ? supabase.from('mm_pools').select('id, pool_id, draw_completed').in('pool_id', drawIds) : null,
  ])

  for (const b of bowls?.data ?? []) steps.set(b.pool_id, bowlStep(b, statusOf.get(b.pool_id)!, now))

  await Promise.all([
    ...(desperations?.data ?? []).map(async (nd) => {
      const { data: weeks } = await supabase
        .from('nd_weeks')
        .select('id, season_year, week_number, lock_at, first_kickoff_at, last_kickoff_at, status, finalized_at')
        .eq('season_year', nd.season_year)
        .order('week_number')
      if (weeks) steps.set(nd.pool_id, desperationStep(statusOf.get(nd.pool_id)!, weeks as NdWeek[], now))
    }),
    ...(squares?.data ?? []).map(async (sq) => {
      const { data: names } = await supabase
        .from('sq_squares').select('id').eq('sq_pool_id', sq.id).not('participant_name', 'is', null).limit(1)
      if (names) steps.set(sq.pool_id, squaresStep({ status: statusOf.get(sq.pool_id)!, numbersLocked: sq.numbers_locked ?? false, hasNames: names.length > 0 }))
    }),
    ...(draws?.data ?? []).map(async (mm) => {
      const { data: entries } = await supabase.from('mm_entries').select('id').eq('mm_pool_id', mm.id).limit(1)
      if (entries) steps.set(mm.pool_id, drawStep({ status: statusOf.get(mm.pool_id)!, drawCompleted: mm.draw_completed ?? false, hasEntries: entries.length > 0 }))
    }),
  ])

  return steps
}
