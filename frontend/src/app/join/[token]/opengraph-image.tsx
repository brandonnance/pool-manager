import { BRAND_CARD, renderShareCard } from '@/lib/og/share-card'
import { createAnonClient } from '@/lib/supabase/anon'

export const alt = 'Pool invite'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

interface ValidateResult {
  valid: boolean
  pool_name?: string
  org_name?: string
}

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  // Read-only check; shows what the invite page already shows a signed-out visitor.
  const { data } = await createAnonClient().rpc('validate_join_link', { p_token: token })
  const invite = data as ValidateResult | null
  if (!invite?.valid || !invite.pool_name) return renderShareCard(BRAND_CARD)

  return renderShareCard({
    kicker: 'Pool invite',
    lead: "You're invited to",
    title: invite.pool_name,
    subtitle: invite.org_name ? `From ${invite.org_name}. Open the link to join.` : 'Open the link to join.',
    motif: 'mark',
  })
}
