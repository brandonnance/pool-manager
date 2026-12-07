/**
 * @fileoverview Bowl Buster entrant page
 * @route /bowls/[slug]/e/[token]
 * @auth Entrant access token (the URL is the credential; it is only ever emailed)
 *
 * @description
 * The private link from the confirmation email: every entry under that email, each with its
 * champion, tiebreaker and picks. While entries are open it offers another entry. Before the
 * lock nothing about anyone else's entries is read for this page. After it, each entry shows its
 * place and points, taken from the same board the public leaderboard is.
 */
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { getEntrantByToken, getPublicPool } from '@/lib/bowl/server'
import { refreshBowlPoolInBackground } from '@/lib/bowl/background-sync'
import { normalizeSubmitSlug } from '@/lib/bowl/submit-slug'
import { entryStandings, loadBoard, type EntryStanding } from '@/lib/bowl/board'
import { poolOver } from '@/lib/bowl/scoring'
import { fmtLockLabel } from '@/lib/bowl/format'
import { shareMetadata } from '@/lib/share-metadata'
import { PublicShell, sheetHeadingClass } from '@/components/brand/public-shell'
import { Stamp } from '@/components/brand/stamp'
import { BRAND_NAME } from '@/components/brand/wordmark'
import { Button } from '@/components/ui/button'
import { MyEntries } from '@/components/bowl/my-entries'
import { MarkMine } from '@/components/bowl/board/mark-mine'

export const dynamic = 'force-dynamic'
/** After the lock the page waits on loadBoard, which may run one live ESPN refresh first (as the board route). */
export const maxDuration = 30

interface PageProps {
  params: Promise<{ slug: string; token: string }>
}

/**
 * A private link: kept out of search engines and out of Referer headers. If it is forwarded
 * anyway, the preview says what it is and shows the pool's public card (no token in its URL).
 */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const slug = normalizeSubmitSlug((await params).slug)
  const found = slug ? await getPublicPool(createAdminClient(), slug) : null
  const hidden = { robots: { index: false, follow: false }, referrer: 'no-referrer' } as const
  if (!slug || !found) return { title: BRAND_NAME, ...hidden }
  return {
    ...shareMetadata({
      title: `Your entries: ${found.pool.name}`,
      tabTitle: 'Your entries',
      description: 'Your private Bowl Buster link. It shows every entry under your email.',
      shareDescription: 'Private link: whoever has it can see your entries and add more.',
      image: `/bowls/${slug}/opengraph-image`,
    }),
    ...hidden,
  }
}

const sheetClass = 'rounded-md border border-rule bg-paper p-4 shadow-sheet sm:p-6'

export default async function BowlEntrantPage({ params }: PageProps) {
  const { slug: rawSlug, token } = await params
  const slug = normalizeSubmitSlug(rawSlug)
  if (!slug) notFound()

  const view = await getEntrantByToken(createAdminClient(), slug, token)
  if (!view) notFound()
  // Until the lock a team can still change under this person's picks: keep the games fresh.
  if (view.beforeLock) refreshBowlPoolInBackground(view.pool)
  const { entrant, state, sheet, entries } = view

  // After the lock: each entry's place and points, and whether the pool is over (the stamp reads
  // Final, as the public page's does). loadBoard refreshes the scores itself, so no second refresh
  // starts here. If it fails the entries still show, without standings, and the stamp reads Locked.
  let standings: Record<string, EntryStanding> | undefined
  let over = false
  if (state === 'locked') {
    try {
      const loaded = await loadBoard(createAdminClient(), slug)
      if (loaded?.state === 'locked') {
        standings = entryStandings(loaded.board, entries.map(e => e.id))
        over = poolOver(loaded.board.games)
      }
    } catch (e) {
      console.error('[bowl/entrant] board unavailable:', e instanceof Error ? e.message : 'unknown error')
    }
  }
  const owing = view.beforeLock ? entries.filter(e => e.needsPick.length > 0) : []

  return (
    <PublicShell
      kicker={`Bowl Buster · ${view.seasonYear} season`}
      title={view.poolName}
      width="xl"
      aside={state === 'locked' ? <Stamp>{over ? 'Final' : 'Locked'}</Stamp> : undefined}
    >
      <section aria-labelledby="entrant-heading" className={sheetClass}>
        <h2 id="entrant-heading" className={`${sheetHeadingClass} max-w-full break-words`}>
          Entries for {entrant.name}
        </h2>
        {state === 'open' && sheet ? (
          <>
            <p className="mt-2 text-ink-muted">
              Entries close <b className="font-semibold text-ink">{fmtLockLabel(sheet.lockAt)}</b>.
            </p>
            <Button asChild className="mt-4">
              <Link href={`/bowls/${slug}/e/${token}/new`}>Add another entry</Link>
            </Button>
          </>
        ) : state === 'locked' ? (
          <>
            <p className="mt-2 text-ink-muted">Picks are locked.</p>
            <Button asChild className="mt-4">
              <Link href={`/bowls/${slug}`}>See the leaderboard</Link>
            </Button>
          </>
        ) : (
          <p className="mt-2 text-ink-muted">Entries aren&apos;t open right now.</p>
        )}
        {owing.length > 0 && (
          <p className="mt-4 font-semibold">
            <a href={`#entry-card-${owing[0].id}`} className="text-stamp underline underline-offset-2">
              {owing.length} of your entries {owing.length === 1 ? 'needs' : 'need'} a pick
            </a>
          </p>
        )}
      </section>

      <MyEntries
        entries={entries} slug={slug} token={token}
        version={sheet?.version ?? ''} lockLabel={sheet ? fmtLockLabel(sheet.lockAt) : ''}
        beforeLock={view.beforeLock} allowEdits={view.allowEdits} standings={standings}
      />
      {state === 'locked' && <MarkMine slug={slug} entryIds={entries.map(e => e.id)} />}
    </PublicShell>
  )
}
