import { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { NdWeek, NdGame } from '@/lib/desperation/types'
import { pickCurrentWeek } from '@/lib/desperation/schedule'
import { sumSeasonPoints } from '@/lib/desperation/scoring'
import { readAll } from '@/lib/desperation/read'
import { entryUrl } from '@/lib/desperation/emails'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * NFL Desperation dashboard data (commissioner view).
 * The pool and schedule are read with the caller's session client. Players and
 * scores are read with the admin client, and only for a commissioner, so a
 * plain member sees the pool shell only.
 * A private link reaches the page only for the viewer's own entry; a super
 * admin gets every link. Commissioners also play, so the raw token never leaves
 * this file.
 * Throws when the players or their scores can't be read, so the page shows its
 * error screen instead of zeros.
 */

export type NdDashboardEntry = {
  id: string
  email: string
  display_name: string | null
  /** The player's private link: null unless it is the viewer's own entry or the viewer is a super admin */
  url: string | null
  active: boolean
  joined_week: number
  invite_sent_at: string | null
  last_seen_at: string | null
  created_at: string
}

/** Who is looking at the page. The caller has already checked these. */
export type NdViewer = {
  email: string | null
  isCommissioner: boolean
  isSuperAdmin: boolean
}

type EntryRow = Omit<NdDashboardEntry, 'url'> & { access_token: string }

export async function getDesperationData(
  supabase: SupabaseClient<Database>,
  poolId: string,
  viewer: NdViewer
) {
  const { data: ndPool } = await supabase
    .from('nd_pools')
    .select('*')
    .eq('pool_id', poolId)
    .maybeSingle()

  if (!ndPool) {
    return {
      ndPoolData: null,
      ndWeeks: [] as NdWeek[],
      ndCurrentWeek: null as NdWeek | null,
      ndCurrentGames: [] as NdGame[],
      ndEntries: [] as NdDashboardEntry[],
      ndSeasonTotals: {} as Record<string, number>,
    }
  }

  // Only a commissioner gets the admin client, so nothing below can read a player for anyone else
  const admin = viewer.isCommissioner ? createAdminClient() : null

  const [{ data: weeksRaw }, rows] = await Promise.all([
    supabase
      .from('nd_weeks')
      .select('id, season_year, week_number, lock_at, first_kickoff_at, last_kickoff_at, status, finalized_at')
      .eq('season_year', ndPool.season_year)
      .order('week_number'),
    admin ? readAll<EntryRow>((from, to) =>
      admin
        .from('nd_entries')
        .select('id, email, display_name, access_token, active, joined_week, invite_sent_at, last_seen_at, created_at', { count: 'exact' })
        .eq('nd_pool_id', ndPool.id)
        .order('created_at')
        .order('id')
        .range(from, to)
    ) : [],
  ])

  const viewerEmail = viewer.email?.toLowerCase() ?? null
  const slug = ndPool.public_slug
  const ndEntries: NdDashboardEntry[] = rows.map(({ access_token, ...entry }) => ({
    ...entry,
    url: slug && (viewer.isSuperAdmin || entry.email === viewerEmail) ? entryUrl(slug, access_token) : null,
  }))

  const ndWeeks = (weeksRaw ?? []) as NdWeek[]
  const ndCurrentWeek = pickCurrentWeek(ndWeeks)

  const { data: gamesRaw } = ndCurrentWeek
    ? await supabase
        .from('nd_games')
        .select('id, season_year, week_number, espn_game_id, home_team, home_abbr, home_logo, away_team, away_abbr, away_logo, kickoff_at, venue, neutral_site, home_score, away_score, status, period, clock, winner, qualifies, last_synced_at')
        .eq('season_year', ndCurrentWeek.season_year)
        .eq('week_number', ndCurrentWeek.week_number)
        .order('kickoff_at')
    : { data: [] }

  // Season total = finalized weeks only, same rule as the player board
  const scores = admin && ndEntries.length
    ? await readAll((from, to) =>
        admin
          .from('nd_week_scores')
          .select('entry_id, points, finalized', { count: 'exact' })
          .in('entry_id', ndEntries.map((e) => e.id))
          .eq('season_year', ndPool.season_year)
          .eq('finalized', true)
          .order('entry_id')
          .order('week_number')
          .range(from, to)
      )
    : []

  const ndSeasonTotals: Record<string, number> = Object.fromEntries(sumSeasonPoints(scores))

  return {
    ndPoolData: ndPool,
    ndWeeks,
    ndCurrentWeek,
    ndCurrentGames: (gamesRaw ?? []) as NdGame[],
    ndEntries,
    ndSeasonTotals,
  }
}
