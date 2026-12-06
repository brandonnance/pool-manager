/**
 * @fileoverview Bowl Buster: change a saved entry from the private link
 * @route /bowls/[slug]/e/[token]/edit/[entryId]
 * @auth Entrant access token (the URL is the credential; it is only ever emailed)
 *
 * @description
 * The entry sheet filled in with one of the entrant's saved entries. Name and email are fixed;
 * the picks, tiebreaker and entry name can change until the first kickoff. Nothing is kept on
 * the device. When edits are off, the lock has passed, or the entry isn't theirs, it goes back
 * to the entries.
 */
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { getEntrantByToken, getPublicPool } from '@/lib/bowl/server'
import { refreshBowlPoolInBackground } from '@/lib/bowl/background-sync'
import { normalizeSubmitSlug } from '@/lib/bowl/submit-slug'
import { fmtLockLabel } from '@/lib/bowl/format'
import { shareMetadata } from '@/lib/share-metadata'
import { PublicShell } from '@/components/brand/public-shell'
import { BRAND_NAME } from '@/components/brand/wordmark'
import { EntrySheet } from '@/components/bowl/entry-sheet'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ slug: string; token: string; entryId: string }>
}

/** A private link: kept out of search engines and Referer headers; the preview is the pool's public card. */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const slug = normalizeSubmitSlug((await params).slug)
  const found = slug ? await getPublicPool(createAdminClient(), slug) : null
  const hidden = { robots: { index: false, follow: false }, referrer: 'no-referrer' } as const
  if (!slug || !found) return { title: BRAND_NAME, ...hidden }
  return {
    ...shareMetadata({
      title: `Edit your entry: ${found.pool.name}`,
      tabTitle: 'Edit your entry',
      description: 'Your private Bowl Buster link. It changes one of your entries.',
      shareDescription: 'Private link: whoever has it can see and change your entries.',
      image: `/bowls/${slug}/opengraph-image`,
    }),
    ...hidden,
  }
}

export default async function BowlEditEntryPage({ params }: PageProps) {
  const { slug: rawSlug, token, entryId } = await params
  const slug = normalizeSubmitSlug(rawSlug)
  if (!slug) notFound()

  const view = await getEntrantByToken(createAdminClient(), slug, token)
  if (!view) notFound()
  // Until the lock a team can still change under this person's picks: keep the games fresh.
  if (view.beforeLock) refreshBowlPoolInBackground(view.pool)
  const entriesHref = `/bowls/${slug}/e/${token}`
  const entry = view.entries.find(e => e.id === entryId)
  if (!view.beforeLock || !view.allowEdits || !view.sheet || !entry) redirect(entriesHref)

  const lockLabel = fmtLockLabel(view.sheet.lockAt)
  return (
    <PublicShell
      kicker={`Bowl Buster · ${view.seasonYear} season`}
      title={view.poolName}
      width="xl"
      subtitle={`Changes are saved when you press Save changes. Picks lock ${lockLabel}.`}
    >
      <EntrySheet
        sheet={view.sheet}
        initial={{
          name: view.entrant.name,
          email: view.entrant.email,
          entryName: entry.entryName,
          tiebreaker: String(entry.tiebreaker),
          bowlPicks: entry.saved.bowlPicks,
          bracket: entry.saved.bracket,
        }}
        lockLabel={lockLabel}
        entriesHref={entriesHref}
        edit={{ entryId, token }}
      />
    </PublicShell>
  )
}
