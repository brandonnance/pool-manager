/**
 * @fileoverview NFL Desperation public landing page
 * @route /desperation/[slug]
 * @auth Public
 *
 * @description
 * The one link the commissioner shares. When joining is open, anyone can enter
 * an email (one entry per email) and receive their private picks link. The same
 * form re-sends the link to players already in the pool. Nothing about the
 * pool's entries or picks is shown here.
 */
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { getJoinState } from '@/lib/desperation/server'
import { joinClosedMessage } from '@/lib/desperation/join'
import { LocalTime } from '@/components/local-time'
import { pickCurrentWeek } from '@/lib/desperation/schedule'
import { JoinForm } from '@/components/desperation/join-form'
import { PublicShell, sheetHeadingClass } from '@/components/brand/public-shell'
import { BRAND_NAME } from '@/components/brand/wordmark'
import { shareMetadata } from '@/lib/share-metadata'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ slug: string }>
}

/** Link preview for group texts: the pool's own name, not the app's. */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const admin = createAdminClient()
  const { data: ndPool } = await admin.from('nd_pools').select('pool_id').eq('public_slug', slug).maybeSingle()
  if (!ndPool) return { title: BRAND_NAME }
  const { data: pool } = await admin.from('pools').select('name').eq('id', ndPool.pool_id).maybeSingle()
  const name = pool?.name ?? 'NFL Desperation'
  return shareMetadata({
    title: name,
    description: 'How desperate are you willing to get? Pick as many games as you dare — every pick has to win.',
    shareDescription: 'How desperate are you willing to get?',
  })
}

export default async function DesperationLandingPage({ params }: PageProps) {
  const { slug } = await params
  const admin = createAdminClient()

  const { data: ndPool } = await admin.from('nd_pools').select('*').eq('public_slug', slug).maybeSingle()
  if (!ndPool) notFound()

  const { data: pool } = await admin.from('pools').select('name, status').eq('id', ndPool.pool_id).single()
  if (!pool) notFound()

  const join = await getJoinState(admin, ndPool, pool.status)
  const startWeek = join.open && join.joinWeek ? join.weeks.find((w) => w.week_number === join.joinWeek) ?? null : null
  // Every week locks at the same time of day; this week's shows it in the visitor's own
  const ruleWeek = startWeek ?? pickCurrentWeek(join.weeks)

  return (
    <PublicShell
      kicker={`NFL Desperation · ${ndPool.season_year} season`}
      title={pool.name}
      subtitle="How desperate are you willing to get?"
      width="md"
    >
      <div className="grid gap-6 md:grid-cols-[1fr_minmax(0,24rem)] md:items-start">
        {/* The rules, before we ask for anything */}
        <section aria-labelledby="how-it-works">
          <h2 id="how-it-works" className={sheetHeadingClass}>How it works</h2>
          <ol className="mt-3 divide-y divide-rule border-y border-rule">
            <li className="flex gap-4 py-3">
              <span className="numeral w-6 shrink-0 text-3xl text-ink">1</span>
              <p className="text-ink">
                <span className="font-bold">Pick as many games as you dare.</span>{' '}
                <span className="text-ink-muted">Straight-up winners, any number each week — one game or the whole slate.</span>
              </p>
            </li>
            <li className="flex gap-4 py-3">
              <span className="numeral w-6 shrink-0 text-3xl text-ink">2</span>
              <p className="text-ink">
                <span className="font-bold">Every pick has to win.</span>{' '}
                <span className="text-ink-muted">Miss one and the week scores zero. Hit them all and it adds up fast: 3 for 3 is 6 points, 5 for 5 is 15, 10 for 10 is 55.</span>
              </p>
            </li>
            <li className="flex gap-4 py-3">
              <span className="numeral w-6 shrink-0 text-3xl text-ink">3</span>
              <p className="text-ink">
                <span className="font-bold">Everything locks {ruleWeek ? <LocalTime at={ruleWeek.lock_at} as="dayAt" /> : 'on Sunday'}.</span>{' '}
                <span className="text-ink-muted">Games lock at kickoff, and nobody sees anyone else&apos;s picks until the Sunday lock.</span>
              </p>
            </li>
          </ol>
        </section>

        <section className="rounded-md border border-rule bg-paper p-5 shadow-sheet sm:p-6">
          {join.open ? (
            <>
              <h2 className="text-lg font-bold">Join the pool</h2>
              <p className="mb-4 mt-1 text-sm text-ink-muted">
                We&apos;ll email you a private link for your picks — no password. Already in? Use the same email and
                we&apos;ll re-send yours.
              </p>
              <JoinForm slug={slug} mode="join" />
              {startWeek && (
                <dl className="mt-5 space-y-1 border-t border-rule pt-4 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-muted">You&apos;d start with</dt>
                    <dd className="font-semibold">Week {startWeek.week_number}</dd>
                  </div>
                  {startWeek.first_kickoff_at && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-muted">First game</dt>
                      <dd className="font-semibold"><LocalTime at={startWeek.first_kickoff_at} /></dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-muted">All picks lock</dt>
                    <dd className="font-semibold"><LocalTime at={startWeek.lock_at} /></dd>
                  </div>
                </dl>
              )}
            </>
          ) : (
            <>
              <h2 className="text-lg font-bold">Lost your link?</h2>
              <p className="mb-4 mt-1 text-sm text-ink-muted">
                Your picks live at a private link that was emailed to you. Enter your email and we&apos;ll send it again.
              </p>
              <JoinForm slug={slug} mode="resend" />
            </>
          )}
          <p className="mt-4 text-xs text-ink-muted">
            {join.open ? 'One entry per person. Your link is private — don’t share it.' : joinClosedMessage(join.reason)}
          </p>
        </section>
      </div>
    </PublicShell>
  )
}
