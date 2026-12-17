'use client'

import { useMemo } from 'react'
import { Flame, Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { canEditPick } from '@/lib/desperation/visibility'
import { scoreWeek, summarizeWeekScore } from '@/lib/desperation/scoring'
import type { NdGame, NdWeek, Selection } from '@/lib/desperation/types'
import { GameCard } from './game-card'
import { LocalTime } from '@/components/local-time'

interface Props {
  week: NdWeek
  games: NdGame[]
  picks: Record<string, Selection>
  saving: Set<string>
  now: number
  onPick: (gameId: string, sel: Selection | null) => void
}

/** Group games by identical kickoff time, in order. */
function groupByKickoff(games: NdGame[]) {
  const groups: Array<{ kickoffAt: string; games: NdGame[] }> = []
  for (const g of games) {
    const last = groups[groups.length - 1]
    if (last && last.kickoffAt === g.kickoff_at) last.games.push(g)
    else groups.push({ kickoffAt: g.kickoff_at, games: [g] })
  }
  return groups
}

const STATE_TEXT = {
  no_picks: 'Zero picks scores zero',
  alive: 'All must hit or you get 0',
  busted: 'One pick lost — 0 this week',
  perfect: 'Perfect week',
} as const

export function PicksPanel({ week, games, picks, saving, now, onPick }: Props) {
  const groups = useMemo(() => groupByKickoff(games), [games])
  const nowDate = new Date(now)
  // Same scorer the board and standings use, so the footer agrees with them
  // (voided picks drop out of the denominator and the max).
  const summary = useMemo(
    () => summarizeWeekScore(scoreWeek(Object.entries(picks).map(([game_id, selection]) => ({ game_id, selection })), games)),
    [picks, games]
  )
  const count = summary.counted

  return (
    <div className="pb-24">
      <div className="mb-4 flex items-start gap-2 rounded-md border border-rule bg-paper-shade px-3 py-2 text-sm text-ink-muted">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        <p>
          <span className="font-semibold text-ink">Picks save automatically.</span> Tap a team to pick it, tap it again to
          clear. There&apos;s no submit button. Each game locks at kickoff, and everything locks <LocalTime at={week.lock_at} as="dayAt" />.
        </p>
      </div>
      <div className="space-y-6">
        {groups.map((grp) => (
          <section key={grp.kickoffAt}>
            <h3 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <LocalTime at={grp.kickoffAt} />
            </h3>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2 md:grid-cols-2">
              {grp.games.map((g) => (
                <GameCard
                  key={g.id}
                  game={g}
                  selection={picks[g.id]}
                  editable={canEditPick(g, week, nowDate)}
                  saving={saving.has(g.id)}
                  onSelect={(sel) => onPick(g.id, sel)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Sticky summary */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t-2 border-ink bg-paper pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3 md:max-w-4xl">
          <div className="flex items-center gap-2">
            <Flame
              className={cn(
                'size-5',
                summary.state === 'busted'
                  ? 'text-ink-muted/50'
                  : count >= 4 ? 'text-stamp' : 'text-ink-muted'
              )}
            />
            <div>
              <div className="text-base font-bold tabular-nums">
                {summary.state === 'no_picks' ? '0 picks' : (
                  <>
                    {summary.right}/{count} <span className="font-normal text-ink-muted">right</span>
                    {summary.voided > 0 && <span className="ml-1 text-xs font-normal text-ink-muted">({summary.voided} voided)</span>}
                  </>
                )}
              </div>
              <div className={cn('text-sm', summary.state === 'busted' ? 'text-stamp' : summary.state === 'perfect' ? 'font-semibold text-ledger' : 'text-ink-muted')}>
                {STATE_TEXT[summary.state]}
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className={cn('numeral text-4xl', summary.state === 'busted' && 'text-stamp', summary.state === 'perfect' && 'text-ledger')}>
              {summary.points}
            </div>
            <div className={cn('text-xs', summary.state === 'busted' ? 'text-stamp' : 'text-ink-muted')}>
              {summary.state === 'busted' ? 'busted' : summary.pointsLabel === 'max' ? 'max pts' : 'pts'}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
