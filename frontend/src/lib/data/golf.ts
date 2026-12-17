import { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

/**
 * Golf pool data fetching.
 * Loads gp_pools config, linked tournament, and performs lazy status sync.
 *
 * NOTE: This module has a side effect — if the computed pool status differs
 * from the stored status, it updates the pools table. This lazy sync keeps
 * the pool status in sync with tournament state without a separate cron job.
 */

/**
 * What `pools.status` should be. The clock opens and locks a golf pool, but only the commissioner
 * finishes it: the first round 4 score marks the tournament completed while people are still playing.
 */
export function computeGolfPoolStatus(
  pool: { stored: string; tournamentId: string | null; entriesEnabled: boolean; picksLockAt: string | null },
  now: Date = new Date()
): 'draft' | 'open' | 'locked' | 'completed' {
  if (pool.stored === 'completed') return 'completed'
  if (!pool.tournamentId) return 'draft'
  if (pool.picksLockAt && now >= new Date(pool.picksLockAt)) return 'locked'
  return pool.entriesEnabled ? 'open' : 'draft'
}

export async function getGolfData(
  supabase: SupabaseClient<Database>,
  poolId: string,
  currentPoolStatus: string
) {
  // Get gp_pool config
  const { data: gpPool } = await supabase
    .from('gp_pools')
    .select('*')
    .eq('pool_id', poolId)
    .single()

  if (!gpPool) {
    return {
      gpPoolData: null,
      gpTournamentData: null,
      statusUpdated: false,
      computedStatus: currentPoolStatus,
    }
  }

  // Get tournament if linked
  let gpTournamentData: {
    id: string; name: string; start_date: string;
    end_date: string; status: string | null
  } | null = null

  if (gpPool.tournament_id) {
    const { data: tournament } = await supabase
      .from('gp_tournaments')
      .select('id, name, start_date, end_date, status')
      .eq('id', gpPool.tournament_id)
      .single()
    gpTournamentData = tournament
  }

  // Lazy status sync: compute what the status should be
  const computedStatus = computeGolfPoolStatus({
    stored: currentPoolStatus,
    tournamentId: gpPool.tournament_id,
    entriesEnabled: gpPool.public_entries_enabled ?? false,
    picksLockAt: gpPool.picks_lock_at,
  })

  let statusUpdated = false
  if (computedStatus !== currentPoolStatus) {
    await supabase
      .from('pools')
      .update({ status: computedStatus })
      .eq('id', poolId)
    statusUpdated = true
  }

  return {
    gpPoolData: gpPool,
    gpTournamentData,
    statusUpdated,
    computedStatus,
  }
}
