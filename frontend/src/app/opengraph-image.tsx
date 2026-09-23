import { BRAND_CARD, renderShareCard } from '@/lib/og/share-card'

// Default preview for every link without its own card (homepage, sign-in,
// anything behind sign-in, which a preview crawler sees as the sign-in page).
export const alt = "BN Pools: squares, pick'em and bracket pools for your group"
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default function Image() {
  return renderShareCard(BRAND_CARD)
}
