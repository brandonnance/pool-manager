'use client'

import { useState } from 'react'
import { Link2, Copy, Check, ExternalLink } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type { NdWeek, NdGame } from '@/lib/desperation/types'
import type { NdDashboardEntry } from '@/lib/data/desperation'
import type { Database } from '@/types/database'
import { NdScheduleCard } from './nd-schedule-card'
import { NdEntriesCard } from './nd-entries-card'
import { NdMyEntryCard } from './nd-my-entry-card'
import { NdJoinSettings } from './nd-join-settings'
import { playoffLine } from './playoff-standings'
import { rankByPoints, type StandingRow } from '@/lib/desperation/scoring'
import type { SeasonFinish } from '@/lib/desperation/playoff'

type NdPoolRow = Database['public']['Tables']['nd_pools']['Row']

interface Props {
  ndPool: NdPoolRow
  weeks: NdWeek[]
  currentWeek: NdWeek | null
  currentGames: NdGame[]
  entries: NdDashboardEntry[]
  seasonTotals: Record<string, number>
  /** Champion and playoff. null until the last season week is final. */
  finish: SeasonFinish | null
  isCommissioner: boolean
  /** pools.status — joining only works while 'open' */
  poolStatus: string
  /** Signed-in user's email, used to find their own entry in the roster */
  viewerEmail: string | null
  /** Absolute site origin (NEXT_PUBLIC_APP_URL) for building shareable links */
  appOrigin: string
}

export function DesperationContent({ ndPool, weeks, currentWeek, currentGames, entries, seasonTotals, finish, isCommissioner, poolStatus, viewerEmail, appOrigin }: Props) {
  const [copied, setCopied] = useState(false)
  const mine = viewerEmail ? entries.find((e) => e.email === viewerEmail.toLowerCase()) ?? null : null

  const publicUrl = ndPool.public_slug ? `${appOrigin}/desperation/${ndPool.public_slug}` : null
  const standings = rankByPoints(entries.filter((e) => e.active).map((e) => ({ entryId: e.id, points: seasonTotals[e.id] ?? 0 })))
  const byId = new Map(entries.map((e) => [e.id, e]))

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {/* min-w-0: a wide child scrolls or wraps inside its column instead of stretching the page */}
      <div className="min-w-0 space-y-6 lg:col-span-2">
        <NdScheduleCard
          seasonYear={ndPool.season_year}
          weeks={weeks}
          currentWeek={currentWeek}
          currentGames={currentGames}
          isCommissioner={isCommissioner}
        />
        {isCommissioner && (
          <NdEntriesCard ndPoolId={ndPool.id} publicSlug={ndPool.public_slug} entries={entries} seasonTotals={seasonTotals} />
        )}
      </div>

      <div className="min-w-0 space-y-6">
        {isCommissioner && (
          <NdMyEntryCard
            ndPoolId={ndPool.id}
            mine={mine}
            viewerEmail={viewerEmail}
            seasonPoints={mine ? seasonTotals[mine.id] ?? 0 : 0}
          />
        )}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><Link2 className="size-4" /> Join link</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {publicUrl ? (
              <>
                <div className="flex items-center gap-1">
                  <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1 text-xs">{publicUrl}</code>
                  <Button size="icon" variant="ghost" className="size-11 md:size-8" onClick={async () => { await navigator.clipboard.writeText(publicUrl); setCopied(true); setTimeout(() => setCopied(false), 1500) }} aria-label="Copy">
                    {copied ? <Check className="size-4 text-ledger" /> : <Copy className="size-4" />}
                  </Button>
                  <Button size="icon" variant="ghost" className="size-11 md:size-8" asChild>
                    <a href={publicUrl} target="_blank" rel="noreferrer" aria-label="Open"><ExternalLink className="size-4" /></a>
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Share this with the group. Anyone who opens it can join with their email and gets their own private picks
                  link, one entry per email. Players who lose their link use the same page to get it re-sent.
                </p>
                {isCommissioner && (
                  <NdJoinSettings
                    ndPoolId={ndPool.id}
                    poolStatus={poolStatus}
                    selfJoinEnabled={ndPool.self_join_enabled}
                    allowMidseasonJoin={ndPool.allow_midseason_join}
                  />
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No slug set. Add one to enable player links.</p>
            )}
          </CardContent>
        </Card>

        {finish && (
          <StandingsCard
            title={`Week ${ndPool.playoff_week} playoff`}
            note={playoffLine(finish, ndPool.grand_prize_week, ndPool.playoff_week)}
            rows={finish.result?.rows ?? finish.playoffIds.map((entryId) => ({ entryId }))}
            byId={byId}
            mark={{ ids: finish.result?.winnerIds ?? [], label: 'Winner' }}
          />
        )}
        <StandingsCard
          title={finish ? 'Final season standings' : 'Standings'}
          note={finish ? `Weeks 1 to ${ndPool.grand_prize_week}` : undefined}
          rows={standings}
          limit={15}
          byId={byId}
          mark={{ ids: finish?.championIds ?? [], label: 'Champion' }}
        />
      </div>
    </div>
  )
}

interface StandingsCardProps {
  title: string
  note?: string
  /** Without a rank the row is a name only: the playoff before its last game ends */
  rows: Array<{ entryId: string } & Partial<StandingRow>>
  limit?: number
  byId: Map<string, NdDashboardEntry>
  mark: { ids: string[]; label: string }
}

function StandingsCard({ title, note, rows, limit = Infinity, byId, mark }: StandingsCardProps) {
  return (
    <section aria-label={title}>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{title}</CardTitle>
          {note && <p className="text-xs text-muted-foreground">{note}</p>}
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No entries yet.</p>
          ) : (
            <ol className="divide-y text-sm">
              {rows.slice(0, limit).map((r) => {
                const e = byId.get(r.entryId)!
                return (
                  <li key={r.entryId} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="flex min-w-0 items-center gap-2">
                      {r.rank !== undefined && (
                        <span className="w-6 shrink-0 tabular-nums text-muted-foreground">{r.tied ? `T${r.rank}` : r.rank}</span>
                      )}
                      <span className="truncate">{e.display_name ?? e.email.split('@')[0]}</span>
                      {mark.ids.includes(r.entryId) && <Badge>{mark.label}</Badge>}
                    </span>
                    {r.points !== undefined && <span className="font-semibold tabular-nums">{r.points}</span>}
                  </li>
                )
              })}
            </ol>
          )}
          {rows.length > limit && (
            <p className="mt-2 text-xs text-muted-foreground">Showing top {limit} of {rows.length}.</p>
          )}
        </CardContent>
      </Card>
    </section>
  )
}
