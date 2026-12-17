import { BRAND_CARD, renderShareCard } from '@/lib/og/share-card'
import { loadInvite } from '@/lib/data/invite'

export const alt = 'Pool invite'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  // Read-only check; shows what the invite page already shows a signed-out visitor.
  const { invite } = await loadInvite(token)
  if (!invite) return renderShareCard(BRAND_CARD)
  const open = invite.toRun ? 'Open the link to say yes.' : 'Open the link to join.'

  return renderShareCard({
    kicker: 'Pool invite',
    lead: invite.lead,
    title: invite.poolName,
    subtitle: invite.orgName ? `From ${invite.orgName}. ${open}` : open,
    motif: 'mark',
  })
}
