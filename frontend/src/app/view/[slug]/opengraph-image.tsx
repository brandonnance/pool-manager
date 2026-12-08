import { BRAND_CARD, renderShareCard } from '@/lib/og/share-card'
import { createAnonClient } from '@/lib/supabase/anon'
import { isBowlSeason } from '@/lib/squares/event-types'
import { squaresFormatLabel } from '@/lib/squares/labels'

export const alt = 'Squares pool'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const supabase = createAnonClient()
  const { data: sqPool } = await supabase
    .from('sq_pools')
    .select('id, pool_id, numbers_locked, mode, event_type')
    .eq('public_slug', slug)
    .maybeSingle()
  const { data: pool } = sqPool
    ? await supabase.from('pools').select('name, status').eq('id', sqPool.pool_id).maybeSingle()
    : { data: null }
  if (!sqPool || !pool) return renderShareCard(BRAND_CARD)

  // A college pool is named for its games (playoff only, or bowls too), as on the page.
  // select('*') so this still works before the `included` column exists.
  const { data: games } = isBowlSeason(sqPool.event_type)
    ? await supabase.from('sq_games').select('*').eq('sq_pool_id', sqPool.id)
    : { data: null }

  const final = pool.status === 'completed'
  return renderShareCard({
    kicker: squaresFormatLabel(sqPool, games),
    title: pool.name,
    subtitle: 'Find your squares and see every winner.',
    stamp: final ? 'Final' : sqPool.numbers_locked ? 'Numbers locked' : undefined,
    tag: !final && !sqPool.numbers_locked ? 'Collecting squares' : undefined,
    motif: 'grid',
  })
}
