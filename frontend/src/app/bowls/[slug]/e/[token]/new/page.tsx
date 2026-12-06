/**
 * @fileoverview Bowl Buster: another entry from the private link
 * @route /bowls/[slug]/e/[token]/new
 * @auth Entrant access token (the URL is the credential; it is only ever emailed)
 *
 * @description
 * The entry sheet with the entrant's name and email filled in. Both stay editable: the server
 * treats the email as who the entry is for. It shares the public sheet's saved draft, so picks
 * already made on this device carry over. When entries aren't open it goes back to the entries.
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
  params: Promise<{ slug: string; token: string }>
}

/** A private link: kept out of search engines and Referer headers; the preview is the pool's public card. */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const slug = normalizeSubmitSlug((await params).slug)
  const found = slug ? await getPublicPool(createAdminClient(), slug) : null
  const hidden = { robots: { index: false, follow: false }, referrer: 'no-referrer' } as const
  if (!slug || !found) return { title: BRAND_NAME, ...hidden }
  return {
    ...shareMetadata({
      title: `Add an entry: ${found.pool.name}`,
      tabTitle: 'Add an entry',
      description: 'Your private Bowl Buster link. It adds an entry under your email.',
      shareDescription: 'Private link: whoever has it can see your entries and add more.',
      image: `/bowls/${slug}/opengraph-image`,
    }),
    ...hidden,
  }
}

export default async function BowlNewEntryPage({ params }: PageProps) {
  const { slug: rawSlug, token } = await params
  const slug = normalizeSubmitSlug(rawSlug)
  if (!slug) notFound()

  const view = await getEntrantByToken(createAdminClient(), slug, token)
  if (!view) notFound()
  // Until the lock a team can still change under this person's picks: keep the games fresh.
  if (view.beforeLock) refreshBowlPoolInBackground(view.pool)
  if (view.state !== 'open' || !view.sheet) redirect(`/bowls/${slug}/e/${token}`)

  const lockLabel = fmtLockLabel(view.sheet.lockAt)
  return (
    <PublicShell
      kicker={`Bowl Buster · ${view.seasonYear} season`}
      title={view.poolName}
      width="xl"
      subtitle={
        <>
          Entries close at the first kickoff: <b className="font-semibold text-ink">{lockLabel}</b>. Pick every game to
          submit.
        </>
      }
    >
      <EntrySheet
        sheet={view.sheet}
        initial={{ name: view.entrant.name, email: view.entrant.email }}
        lockLabel={lockLabel}
        entriesHref={`/bowls/${slug}/e/${token}`}
      />
    </PublicShell>
  )
}
