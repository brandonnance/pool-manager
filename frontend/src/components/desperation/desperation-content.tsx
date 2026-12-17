'use client'

import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Figures, NeedsYou, Overview, ShareLink, TopList } from '@/components/pools/overview'
import { PoolTabs, usePoolTab } from '@/components/pools/pool-tabs'
import type { NdWeek, NdGame } from '@/lib/desperation/types'
import type { NdDashboardEntry } from '@/lib/data/desperation'
import type { Database } from '@/types/database'
import { NdScheduleCard } from './nd-schedule-card'
import { NdEntriesCard } from './nd-entries-card'
import { NdMyEntryCard } from './nd-my-entry-card'
import { NdJoinSettings } from './nd-join-settings'
import { playoffLine } from './playoff-standings'
import { rankByPoints } from '@/lib/desperation/scoring'
import type { SeasonFinish } from '@/lib/desperation/playoff'
import { desperationNeeds } from '@/lib/pools/needs-you'
import type { PoolStep } from '@/lib/pools/pool-step'

type NdPoolRow = Database['public']['Tables']['nd_pools']['Row']

interface Props {
  ndPool: NdPoolRow
  weeks: NdWeek[]
  currentWeek: NdWeek | null
  currentGames: NdGame[]
  /** Empty for a member: players are read for a commissioner only */
  entries: NdDashboardEntry[]
  seasonTotals: Record<string, number>
  /** Champion and playoff. null until the last season week is final. */
  finish: SeasonFinish | null
  /** Signed-in user's email, used to find their own entry in the roster */
  viewerEmail: string | null
  /** For the commissioner: the pool's name and status strip, which the tabs go under. null for a member. */
  manage: { header: ReactNode; step: PoolStep } | null
}

/** An NFL Desperation pool's page: tabs for the commissioner, the schedule and the share link for a member. */
export function DesperationContent({ manage, ...pool }: Props) {
  if (manage) return <Commissioner {...pool} {...manage} />
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {/* min-w-0: a wide child scrolls or wraps inside its column instead of stretching the page */}
      <div className="min-w-0 space-y-6 lg:col-span-2"><Schedule {...pool} isCommissioner={false} /></div>
      <div className="min-w-0 space-y-6">
        <Share ndPool={pool.ndPool} />
        <Standings {...pool} empty="No entries yet." />
      </div>
    </div>
  )
}

type Pool = Omit<Props, 'manage'>

function Commissioner({ header, step, ...pool }: Pool & NonNullable<Props['manage']>) {
  const { tab, setTab, goTo, show } = usePoolTab()
  const { ndPool, weeks, entries, seasonTotals, viewerEmail } = pool
  const needs = desperationNeeds({ step, weeksLoaded: weeks.length, players: entries })
  const active = entries.filter((e) => e.active)
  const mine = viewerEmail ? entries.find((e) => e.email === viewerEmail.toLowerCase()) ?? null : null

  return (
    <PoolTabs tab={tab} onTab={setTab} header={header} tabs={[
      {
        key: 'overview', label: 'Overview', content: (
          <Overview
            main={<>
              <NeedsYou needs={needs} onGo={goTo} />
              <Standings {...pool} empty={weeks.some((w) => w.status === 'final') ? 'No entries yet.' : 'Standings start when Week 1 is final.'} />
            </>}
            side={<>
              <NdMyEntryCard ndPoolId={ndPool.id} mine={mine} viewerEmail={viewerEmail} seasonPoints={mine ? seasonTotals[mine.id] ?? 0 : 0} />
              <Share ndPool={ndPool} />
              <Figures figures={[
                [active.length, 'Players'],
                [active.filter((e) => e.last_seen_at).length, 'Opened their link'],
                [weeks.filter((w) => w.status === 'final').length, 'Weeks final'],
              ]} />
            </>}
          />
        ),
      },
      { key: 'entries', label: 'Entries', content: <NdEntriesCard ndPoolId={ndPool.id} publicSlug={ndPool.public_slug} entries={entries} seasonTotals={seasonTotals} show={show} /> },
      { key: 'games', label: 'Games', count: needs.filter((n) => n.tab === 'games').length, content: <Schedule {...pool} isCommissioner /> },
      {
        key: 'settings', label: 'Settings', content: (
          <Card>
            <CardHeader><CardTitle className="text-base">Rules for this pool</CardTitle></CardHeader>
            <CardContent>
              <NdJoinSettings ndPoolId={ndPool.id} selfJoinEnabled={ndPool.self_join_enabled} allowMidseasonJoin={ndPool.allow_midseason_join} />
            </CardContent>
          </Card>
        ),
      },
    ]} />
  )
}

function Schedule({ ndPool, weeks, currentWeek, currentGames, isCommissioner }: Pool & { isCommissioner: boolean }) {
  return <NdScheduleCard seasonYear={ndPool.season_year} weeks={weeks} currentWeek={currentWeek} currentGames={currentGames} isCommissioner={isCommissioner} />
}

function Share({ ndPool }: Pick<Props, 'ndPool'>) {
  return (
    <ShareLink path={ndPool.public_slug ? `/desperation/${ndPool.public_slug}` : null}>
      People join here with their email and get their own private link, one entry per email. Anyone who loses theirs gets it sent again here.
    </ShareLink>
  )
}

/** The Week 18 playoff once it is set, then the season. Totals count finished weeks only. */
function Standings({ ndPool, entries, seasonTotals, finish, empty }: Pool & { empty: string }) {
  const byId = new Map(entries.map((e) => [e.id, e]))
  const nameOf = (id: string) => { const e = byId.get(id)!; return e.display_name ?? e.email.split('@')[0] }
  const place = (r: { rank: number; tied: boolean }) => (r.tied ? `T${r.rank}` : String(r.rank))
  // Before the first finished week everyone would be level at zero
  const scored = Object.keys(seasonTotals).length > 0
  const season = scored ? rankByPoints(entries.filter((e) => e.active).map((e) => ({ entryId: e.id, points: seasonTotals[e.id] ?? 0 }))) : []
  return (
    <>
      {finish && (
        <TopList
          title={`Week ${ndPool.playoff_week} playoff`}
          note={playoffLine(finish, ndPool.grand_prize_week, ndPool.playoff_week)}
          limit={15}
          empty="Nobody is in the playoff."
          rows={finish.result
            ? finish.result.rows.map((r) => ({ key: r.entryId, place: place(r), name: nameOf(r.entryId), value: r.points, badge: finish.result!.winnerIds.includes(r.entryId) ? 'Winner' : undefined }))
            // A name only until the last game ends: commissioners play too
            : finish.playoffIds.map((id) => ({ key: id, name: nameOf(id) }))}
        />
      )}
      <TopList
        title={finish ? 'Final season standings' : 'Standings'}
        note={finish ? `Weeks 1 to ${ndPool.grand_prize_week}` : undefined}
        empty={empty}
        rows={season.map((r) => ({ key: r.entryId, place: place(r), name: nameOf(r.entryId), value: r.points, badge: finish?.championIds.includes(r.entryId) ? 'Champion' : undefined }))}
      />
    </>
  )
}
