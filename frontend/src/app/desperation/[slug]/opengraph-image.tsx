import { BRAND_CARD, renderShareCard } from '@/lib/og/share-card'
import { createAdminClient } from '@/lib/supabase/admin'
import { getJoinState } from '@/lib/desperation/server'
import { nextOpenWeek, pickCurrentWeek } from '@/lib/desperation/schedule'
import { isWeekLocked } from '@/lib/desperation/visibility'
import { SITE_TIMEZONE, fmtWeekdayClock } from '@/lib/display-time'

// Shared by the join page and (inherited) the private picks pages under it.
// Only public facts: pool name, season, week, lock time. Never entries or picks.
export const alt = 'NFL Desperation pool'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const admin = createAdminClient()
  const { data: ndPool } = await admin.from('nd_pools').select('*').eq('public_slug', slug).maybeSingle()
  const { data: pool } = ndPool
    ? await admin.from('pools').select('name, status').eq('id', ndPool.pool_id).maybeSingle()
    : { data: null }
  if (!ndPool || !pool) return renderShareCard(BRAND_CARD)

  const join = await getJoinState(admin, ndPool, pool.status)
  const final = join.reason === 'season_over' || pool.status === 'completed'
  // The week people are picking now: once a week locks Sunday noon, the next one opens.
  const current = pickCurrentWeek(join.weeks)
  const week = current ? nextOpenWeek(join.weeks, current) ?? current : null

  let detail: string | undefined
  if (final) detail = `${ndPool.season_year} season complete`
  else if (week) detail = isWeekLocked(week) ? `Week ${week.week_number} · picks locked` : `Week ${week.week_number} · picks lock ${fmtWeekdayClock(week.lock_at, SITE_TIMEZONE)}`

  return renderShareCard({
    kicker: `NFL Desperation · ${ndPool.season_year} season`,
    title: pool.name,
    subtitle: 'How desperate are you willing to get?',
    stamp: final ? 'Final' : undefined,
    tag: join.open ? 'Open to join' : undefined,
    detail,
    motif: 'ladder',
  })
}
