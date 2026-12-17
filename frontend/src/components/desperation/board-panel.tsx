'use client'

import { useMemo } from 'react'
import { EyeOff, Skull, Trophy, Activity } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { entryWeekState, summarizeWeekScore } from '@/lib/desperation/scoring'
import type { BoardEntry, BoardPayload, NdGame, Selection } from '@/lib/desperation/types'
import { LocalTime } from '@/components/local-time'
import { WeekNav } from './week-nav'
import { WeekScoreLine } from './week-score-line'

interface Props {
  board: BoardPayload
  viewWeek: number
  onChangeWeek: (w: number) => void
}

function pickOutcome(game: NdGame, sel: Selection): 'won' | 'lost' | 'tie' | 'live' | 'pending' {
  if (game.status === 'final') {
    if (game.winner === 'tie') return 'tie'
    return game.winner === sel ? 'won' : 'lost'
  }
  if (game.status === 'in_progress') return 'live'
  return 'pending'
}

function StateBadge({ state }: { state: ReturnType<typeof entryWeekState> }) {
  switch (state) {
    case 'busted':
      return <Badge variant="outline" className="gap-1 border-stamp text-stamp"><Skull className="size-3" /> Busted</Badge>
    case 'perfect':
      return <Badge className="gap-1"><Trophy className="size-3" /> Perfect</Badge>
    case 'alive':
      return <Badge variant="secondary" className="gap-1"><Activity className="size-3" /> Alive</Badge>
    default:
      return <Badge variant="outline">No picks</Badge>
  }
}

/**
 * Week board. Before the Sunday-noon lock only the viewer's own row carries
 * picks and a score; every other row is name-only. After the lock, everyone's
 * picks (with live/won/lost coloring) and X/Y · max lines are shown, sorted
 * alive-by-max first, busted last.
 *
 * Playoff week: the playoff players come first, then everyone playing for fun.
 */
export function BoardPanel({ board, viewWeek, onChangeWeek }: Props) {
  const { week, games, entries, countsVisible, playoffWeek, finish } = board

  const sorted = useMemo(() => {
    const rows = [...entries]
    if (countsVisible) {
      rows.sort((a, b) => {
        const sa = a.score, sb = b.score
        if (sa && sb) {
          if (sa.busted !== sb.busted) return sa.busted ? 1 : -1
          const pa = summarizeWeekScore(sa).points, pb = summarizeWeekScore(sb).points
          if (pb !== pa) return pb - pa
          if (sb.correct !== sa.correct) return sb.correct - sa.correct
        }
        return a.name.localeCompare(b.name)
      })
    } else {
      rows.sort((a, b) => (a.isMe ? -1 : b.isMe ? 1 : a.name.localeCompare(b.name)))
    }
    return rows
  }, [entries, countsVisible])

  const inPlayoff = new Set(week.week_number === playoffWeek ? finish?.playoffIds : [])
  const groups =
    inPlayoff.size > 0
      ? [
          { title: `Week ${playoffWeek} playoff`, rows: sorted.filter((e) => inPlayoff.has(e.id)) },
          { title: 'Playing for fun', rows: sorted.filter((e) => !inPlayoff.has(e.id)) },
        ].filter((g) => g.rows.length > 0)
      : null

  return (
    <div className="space-y-3">
      <WeekNav board={board} viewWeek={viewWeek} onChangeWeek={onChangeWeek} />

      {!countsVisible && (
        <div className="flex items-start gap-2 rounded-md border border-dashed border-field bg-paper-shade p-3 text-sm text-ink-muted">
          <EyeOff className="mt-0.5 size-4 shrink-0" />
          <div>
            Everyone&apos;s picks, counts, and points stay hidden until{' '}
            <span className="font-semibold text-ink"><LocalTime at={week.lock_at} as="dayAt" /></span>. Only you can see yours.
          </div>
        </div>
      )}

      {groups ? (
        groups.map((g) => (
          <section key={g.title} aria-label={g.title} className="space-y-2 pt-2">
            <h2 className="font-display text-2xl leading-none">{g.title}</h2>
            <EntryCards entries={g.rows} games={games} />
          </section>
        ))
      ) : (
        <EntryCards entries={sorted} games={games} />
      )}
    </div>
  )
}

function EntryCards({ entries, games }: { entries: BoardEntry[]; games: NdGame[] }) {
  return (
    <ul className="grid gap-2 md:grid-cols-2">
      {entries.map((e) => {
        const state = e.score ? entryWeekState(e.score) : null
        // Server already gated e.picks: own picks always, others' only once the week is locked
        const revealed = games
          .map((g) => ({ g, sel: e.picks[g.id] }))
          .filter((x): x is { g: NdGame; sel: Selection } => !!x.sel)
        return (
          <li key={e.id} className={cn('rounded-md border bg-paper p-3 shadow-sheet', e.isMe ? 'border-ink' : 'border-rule')}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('font-semibold', e.isMe && 'font-bold')}>
                {e.isMe ? <span className="hl">{e.name} (you)</span> : e.name}
              </span>
              {state && <StateBadge state={state} />}
              {e.score && <WeekScoreLine score={e.score} className="ml-auto text-sm" />}
            </div>
            {revealed.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {revealed.map(({ g, sel }) => {
                  const o = pickOutcome(g, sel)
                  const abbr = sel === 'home' ? g.home_abbr : g.away_abbr
                  return (
                    <span
                      key={g.id}
                      className={cn(
                        'rounded-sm border px-2 py-0.5 text-xs font-bold tabular-nums',
                        o === 'won' && 'border-ledger bg-hl-green text-ink',
                        o === 'lost' && 'border-stamp/60 bg-paper text-stamp line-through',
                        o === 'tie' && 'border-rule bg-paper-shade text-ink-muted line-through',
                        o === 'live' && 'border-ink bg-hl-orange text-ink',
                        o === 'pending' && 'border-rule text-ink'
                      )}
                      title={`${g.away_abbr} @ ${g.home_abbr}`}
                    >
                      {abbr}
                    </span>
                  )
                })}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
