/**
 * @fileoverview Every change anyone signed in has made, newest first
 * @route /admin/history
 * @auth Super admin only
 *
 * @search_params
 * - pool, person: narrow to one pool or one account (ids)
 * - page: from 1, a hundred saves each
 *
 * The database writes the history (docs/migrations/2026-12-17-change-history.sql). Design:
 * docs/superpowers/specs/2026-12-17-change-history-design.md
 */
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { HistoryFilters } from '@/components/history/history-filters'
import { historyHref } from '@/components/history/history-href'
import { HistoryList } from '@/components/history/history-list'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { getHistory } from '@/lib/data/history'
import { createClient } from '@/lib/supabase/server'

const ID = /^[0-9a-f-]{36}$/i

export default async function HistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  // Checked before anything is read: the history covers every pool on the site
  const { data: profile } = await supabase.from('profiles').select('is_super_admin').eq('id', user.id).maybeSingle()
  if (profile?.is_super_admin !== true) redirect('/dashboard')

  const query = await searchParams
  const id = (value: unknown) => (typeof value === 'string' && ID.test(value) ? value : undefined)
  const filter = { poolId: id(query.pool), personId: id(query.person), page: Math.min(Math.max(Number.parseInt(String(query.page), 10) || 1, 1), 1000) }
  const history = await getHistory(filter).catch((e) => {
    console.error('[admin/history]', e instanceof Error ? e.message : 'could not be read')
    return null
  })

  return (
    <div className="space-y-6">
      <div className="border-b border-rule pb-4">
        <h1 className="font-display text-5xl leading-none">Change history</h1>
        <p className="mt-2 text-sm text-ink-muted">
          What you and the commissioners changed, and when. Players&apos; picks and scores from ESPN are not here. Commissioners cannot see this page.
        </p>
      </div>
      {history === null ? <p className="text-sm">The changes could not be read just now. Reload the page to try again.</p> : (
        <>
          <HistoryFilters pools={history.pools} people={history.people} poolId={filter.poolId} personId={filter.personId} />
          <Card>
            <CardContent className="text-sm">
              {history.lines.length > 0
                ? <HistoryList lines={history.lines} />
                : <p className="text-ink-muted">{filter.poolId || filter.personId ? 'No changes here yet.' : 'No changes yet. They show up here from now on.'}</p>}
            </CardContent>
          </Card>
          {(history.page > 1 || history.more) && (
            <div className="flex justify-between gap-3">
              {history.page > 1 ? <Button asChild variant="outline"><Link href={historyHref({ ...filter, page: history.page - 1 })}>Newer changes</Link></Button> : <span />}
              {history.more && <Button asChild variant="outline"><Link href={historyHref({ ...filter, page: history.page + 1 })}>Older changes</Link></Button>}
            </div>
          )}
        </>
      )}
    </div>
  )
}
