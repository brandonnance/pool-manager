import { BRAND_CARD, renderShareCard } from '@/lib/og/share-card'
import { createAnonClient } from '@/lib/supabase/anon'

export const alt = 'March Madness blind draw'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const supabase = createAnonClient()
  const { data: mmPool } = await supabase
    .from('mm_pools')
    .select('id, pool_id, tournament_year')
    .eq('public_slug', slug)
    .maybeSingle()
  if (!mmPool) return renderShareCard(BRAND_CARD)

  const [{ data: pool }, { data: games }, { data: entries }] = await Promise.all([
    supabase.from('pools').select('name').eq('id', mmPool.pool_id).maybeSingle(),
    supabase.from('mm_games').select('status').eq('mm_pool_id', mmPool.id),
    supabase.from('mm_entries').select('display_name, eliminated').eq('mm_pool_id', mmPool.id),
  ])
  if (!pool) return renderShareCard(BRAND_CARD)

  // Same rule as the page: once every game is final, the last one standing won.
  const allGames = games ?? []
  const allEntries = entries ?? []
  const complete = allGames.length > 0 && allGames.every((g) => g.status === 'final')
  const alive = allEntries.filter((e) => !e.eliminated)
  const champion = complete ? alive[0]?.display_name ?? null : null

  return renderShareCard({
    kicker: `March Madness ${mmPool.tournament_year} · blind draw`,
    title: pool.name,
    subtitle: "Who's alive, who's out, and who's holding what.",
    stamp: complete ? 'Final' : undefined,
    detail: complete
      ? champion ? `${champion} wins it all` : undefined
      : allEntries.length > 0 ? `${alive.length} of ${allEntries.length} still alive` : undefined,
    motif: 'bracket',
  })
}
