/**
 * @fileoverview Bowl Buster public page
 * @route /bowls/[slug]
 * @auth Public
 *
 * @description
 * The one link the commissioner shares. While entries are open it is the entry
 * sheet: anyone fills it in, no account. Before the lock nothing about any entry
 * reaches the browser except how many there are. Once picks lock it is the live
 * leaderboard.
 */
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { errorMessage, getPublicPool, getSheet, isBowlPoolOver } from '@/lib/bowl/server'
import { refreshBowlPoolInBackground } from '@/lib/bowl/background-sync'
import { loadBoard, type BoardLoad } from '@/lib/bowl/board'
import { normalizeSubmitSlug } from '@/lib/bowl/submit-slug'
import { LocalTime } from '@/components/local-time'
import { entryState } from '@/lib/bowl/entry-rules'
import { poolOver } from '@/lib/bowl/scoring'
import { shareMetadata } from '@/lib/share-metadata'
import { PublicShell, sheetHeadingClass } from '@/components/brand/public-shell'
import { Stamp } from '@/components/brand/stamp'
import { BRAND_NAME } from '@/components/brand/wordmark'
import { EntrySheet } from '@/components/bowl/entry-sheet'
import { BowlBoard } from '@/components/bowl/board/bowl-board'
import { LostLink } from '@/components/links/lost-link'

export const dynamic = 'force-dynamic'
/** After the lock the page waits on loadBoard, which may run one live ESPN refresh first (as the board route). */
export const maxDuration = 30

interface PageProps {
  params: Promise<{ slug: string }>
}

/** Link preview for group texts: the pool's own name. The image is opengraph-image.tsx beside this page. */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const slug = normalizeSubmitSlug((await params).slug)
  const found = slug ? await getPublicPool(createAdminClient(), slug) : null
  if (!found) return { title: BRAND_NAME }
  // After the lock the link is the leaderboard; the preview says so. Nothing about an entry goes in.
  if (entryState(found.bowlPool, found.pool.status, new Date()) === 'locked') {
    // Entry names are often people's names: the leaderboard is public to anyone with the link,
    // but search engines are asked to leave it out. The sheet before the lock names nobody.
    const over = await isBowlPoolOver(createAdminClient(), found.bowlPool.id)
    return {
      ...shareMetadata({
        title: found.pool.name,
        description: over ? 'Final standings are up.' : 'The leaderboard is up: every entry and every pick, scored live.',
      }),
      robots: { index: false, follow: false },
    }
  }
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
    // Keep matchups, times and lines fresh while entries are open.
    refreshBowlPoolInBackground(bowlPool)

    return (
      <PublicShell
        kicker={kicker}
        title={poolName}
        width="xl"
        aside={<LostLink />}
        subtitle={
          <>
            Entries close at the first kickoff: <b className="font-semibold text-ink"><LocalTime at={sheet.lockAt} /></b>. Pick every game to
            submit.
            <span className="mt-1 block text-sm">{entries(entryCount)} in so far</span>
          </>
        }
      >
        <EntrySheet sheet={sheet} lockAt={sheet.lockAt} />
      </PublicShell>
    )
  }

  if (state === 'locked') {
    // loadBoard refreshes the scores itself (first, while a game is in play; else in the background).
    // If it fails, the "goes up here shortly" notice below shows instead of an error page.
    let loaded: BoardLoad | null = null
    try {
      loaded = await loadBoard(admin, slug)
    } catch (e) {
      // A fixed phrase and the error's message: never the URL.
      console.error('[bowl/public] board unavailable:', errorMessage(e))
    }
    if (loaded?.state === 'locked') {
      return (
        <PublicShell kicker={kicker} title={poolName} width="fluid" aside={<><LostLink /><Stamp>{poolOver(loaded.board.games) ? 'Final' : 'Locked'}</Stamp></>}>
          <BowlBoard initial={loaded.board} />
        </PublicShell>
      )
    }
  }

  return (
    <PublicShell kicker={kicker} title={poolName} width="xl" aside={entryCount > 0 && <LostLink />}>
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
