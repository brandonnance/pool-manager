/**
 * @fileoverview Legacy March Madness public URL
 * @route /madness/[slug]
 * @auth Public
 *
 * @description
 * Old share links pointed here. The full public bracket lives at
 * /view/mm/[slug] (same public_slug), so forward there.
 */
import { redirect } from 'next/navigation'

export default async function LegacyMadnessPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  redirect(`/view/mm/${encodeURIComponent(slug)}`)
}
