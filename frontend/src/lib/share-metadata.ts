import type { Metadata } from 'next'
import { BRAND_NAME } from '@/components/brand/wordmark'

/**
 * Page metadata in the shape link previews (iMessage, group texts, Slack) read.
 *
 * - `title` is what the preview shows in bold; the browser tab gets "title · <BRAND_NAME>"
 *   (or `tabTitle`, when the tab wants something shorter than the preview).
 * - `description` is the longer line for search results.
 * - `shareDescription` is the shorter line under the preview, when different.
 *
 * The preview image comes from an opengraph-image.tsx file in the page's own
 * folder. A page without one must pass `image` (that route's URL path):
 * setting openGraph here stops Next.js from inheriting a parent folder's image.
 */
export function shareMetadata({
  title,
  tabTitle,
  description,
  shareDescription,
  image,
}: {
  title: string
  tabTitle?: string
  description: string
  shareDescription?: string
  image?: string
}): Metadata {
  const short = shareDescription ?? description
  const images = image ? [{ url: image, width: 1200, height: 630 }] : undefined
  return {
    title: `${tabTitle ?? title} · ${BRAND_NAME}`,
    description,
    openGraph: { title, description: short, siteName: BRAND_NAME, type: 'website', ...(images && { images }) },
    twitter: { card: 'summary_large_image', title, description: short, ...(images && { images }) },
  }
}

/** The site-wide default card (app/opengraph-image.tsx). */
export const DEFAULT_SHARE_IMAGE = '/opengraph-image'
