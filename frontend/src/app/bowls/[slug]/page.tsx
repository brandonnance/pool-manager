/**
 * @fileoverview Bowl Buster public page
 * @route /bowls/[slug]
 * @auth Public
 *
 * @description
 * The one link the commissioner shares. While entries are open it is the entry
 * sheet: anyone fills it in, no account. Before the lock nothing about any entry
 * reaches the browser except how many there are.
 */
import type { Metadata } from 'next'
import { after } from 'next/server'
import { notFound } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPublicPool, getSheet, lazySyncBowlPool } from '@/lib/bowl/server'
import { shouldLazySync } from '@/lib/bowl/sync'
import { normalizeSubmitSlug } from '@/lib/bowl/submit-slug'
import { fmtLockLabel } from '@/lib/bowl/format'
import { shareMetadata } from '@/lib/share-metadata'
import { PublicShell, sheetHeadingClass } from '@/components/brand/public-shell'
import { Stamp } from '@/components/brand/stamp'
import { BRAND_NAME } from '@/components/brand/wordmark'
import { EntrySheet } from '@/components/bowl/entry-sheet'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ slug: string }>
}

/** Link preview for group texts: the pool's own name. The image is opengraph-image.tsx beside this page. */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const slug = normalizeSubmitSlug((await params).slug)
  const found = slug ? await getPublicPool(createAdminClient(), slug) : null
  if (!found) return { title: BRAND_NAME }
  return shareMetadata({
    title: found.pool.name,
    description: 'Pick every bowl and fill out the playoff bracket. Margin of victory scores.',
    shareDescription: 'Pick every bowl. Fill out the bracket.',
  })
}

// A short notice: one sheet, kept to a readable width under the wide masthead.
const noticeClass = 'max-w-2xl rounded-md border border-rule bg-paper p-4 shadow-sheet sm:p-6'

const entries = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`

export default async function BowlBusterPage({ params }: PageProps) {
  const slug = normalizeSubmitSlug((await params).slug)
  if (!slug) notFound()

  const admin = createAdminClient()
  const found = await getSheet(admin, slug)
  if (!found) notFound()
  const { state, bowlPool, poolName, entryCount, sheet } = found

  const kicker = `Bowl Buster · ${bowlPool.season_year} season`

  if (state === 'open' && sheet) {
    // Keep matchups, times and lines fresh while entries are open. Runs after the response
    // is sent: this visitor sees the last sync, the next one sees the refresh.
    if (shouldLazySync(bowlPool, new Date())) after(() => lazySyncBowlPool(admin, bowlPool.id))

    const lockLabel = fmtLockLabel(sheet.lockAt)
    return (
      <PublicShell
        kicker={kicker}
        title={poolName}
        width="xl"
        subtitle={
          <>
            Entries close at the first kickoff: <b className="font-semibold text-ink">{lockLabel}</b>. Pick every game to
            submit.
            <span className="mt-1 block text-sm">{entries(entryCount)} in so far</span>
          </>
        }
      >
        <EntrySheet sheet={sheet} lockLabel={lockLabel} />
      </PublicShell>
    )
  }

  return (
    <PublicShell kicker={kicker} title={poolName} width="xl">
      {state === 'locked' ? (
        <section className={noticeClass}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h2 className={sheetHeadingClass}>Entries are closed</h2>
            <Stamp>Locked</Stamp>
          </div>
          <p className="mt-2 text-ink-muted">
            {entries(entryCount)} {entryCount === 1 ? 'is' : 'are'} in. The leaderboard goes up here shortly.
          </p>
        </section>
      ) : (
        <section className={noticeClass}>
          <h2 className={sheetHeadingClass}>Entries aren&apos;t open yet</h2>
          <p className="mt-2 text-ink-muted">Check back soon.</p>
        </section>
      )}
    </PublicShell>
  )
}
