import { BRAND_CARD, OG_CONTENT_TYPE, OG_SIZE, renderShareCard } from '@/lib/og/share-card'
import { createAdminClient } from '@/lib/supabase/admin'
import { getSheet, isBowlPoolOver } from '@/lib/bowl/server'
import { normalizeSubmitSlug } from '@/lib/bowl/submit-slug'
import { SITE_TIMEZONE, fmtMoment } from '@/lib/display-time'

// The public page's card; the private entries pages point at it by URL (never with a token).
// Only what the public page shows a signed-out visitor: name, season, open or locked, the lock,
// and once picks are locked the entry count (the leaderboard is public). Never a pick or a person.
export const alt = 'Bowl Buster pool'
export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const slug = normalizeSubmitSlug((await params).slug)
  const found = slug ? await getSheet(createAdminClient(), slug) : null
  if (!found) return renderShareCard(BRAND_CARD)

  // The same test the page uses before it shows the sheet.
  const locked = found.state === 'locked'
  // Over: every counted game final, read from game status only (what the public board shows). No winner's name.
  const over = locked && await isBowlPoolOver(createAdminClient(), found.bowlPool.id)
  const open = found.state === 'open' && found.sheet ? found.sheet : null
  return renderShareCard({
    kicker: `Bowl Buster · ${found.bowlPool.season_year} season`,
    title: found.poolName,
    subtitle: over ? 'Final standings' : locked ? 'Leaderboard' : 'Pick every bowl. Fill out the bracket.',
    tag: open ? 'Open to join' : undefined,
    stamp: locked ? (over ? 'Final' : 'Locked') : undefined,
    detail: locked
      ? `${found.entryCount} ${found.entryCount === 1 ? 'entry' : 'entries'}`
      : open ? `Entries close ${fmtMoment(open.lockAt, SITE_TIMEZONE)}` : undefined,
    motif: 'bracket',
  })
}
