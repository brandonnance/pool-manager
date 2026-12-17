'use client'

import { Lock, Check, X, Minus } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { NdGame, Selection } from '@/lib/desperation/types'
import { useViewerZone } from '@/components/local-time'
import { fmtWeekdayClock } from '@/lib/display-time'
import { fmtPeriod } from './format'

interface Props {
  game: NdGame
  selection: Selection | undefined
  editable: boolean
  saving?: boolean
  onSelect: (sel: Selection | null) => void
}

function TeamButton({
  side, game, selected, editable, outcome, onClick,
}: {
  side: Selection
  game: NdGame
  selected: boolean
  editable: boolean
  outcome: 'won' | 'lost' | 'tie' | null
  onClick: () => void
}) {
  const abbr = side === 'home' ? game.home_abbr : game.away_abbr
  const name = side === 'home' ? game.home_team : game.away_team
  const logo = side === 'home' ? game.home_logo : game.away_logo
  const score = side === 'home' ? game.home_score : game.away_score
  const showScore = game.status !== 'scheduled' && game.status !== 'postponed' && score !== null

  return (
    <button
      type="button"
      disabled={!editable}
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'flex min-h-14 min-w-0 flex-1 items-center gap-2 rounded-md border-2 px-3 py-2 text-left transition-colors',
        selected
          ? outcome === 'lost'
            ? 'border-stamp bg-stamp/5'
            : outcome === 'won'
              ? 'border-ledger bg-hl-green'
              : 'border-ink bg-hl-yellow'
          : editable
            ? 'border-rule bg-paper hover:border-field'
            : 'border-dashed border-rule bg-paper text-ink-muted',
        editable && 'active:scale-[0.99]'
      )}
    >
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt="" className="size-7 shrink-0" />
      ) : (
        <div className="size-7 shrink-0 rounded-full bg-paper-shade" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          <span className={cn('font-display text-2xl leading-none tracking-[0.03em]', outcome === 'lost' && 'line-through decoration-stamp decoration-2')}>{abbr}</span>
          <span className="truncate text-xs text-ink-muted">{name}</span>
        </div>
      </div>
      {showScore && (
        <span className={cn('numeral text-3xl', outcome === 'won' ? 'text-ledger' : 'text-ink')}>
          {score}
        </span>
      )}
      {selected && outcome === 'won' && <Check aria-label="Won" className="size-5 shrink-0 text-ledger" />}
      {selected && outcome === 'lost' && <X aria-label="Lost" className="size-5 shrink-0 text-stamp" />}
    </button>
  )
}

export function GameCard({ game, selection, editable, saving, onSelect }: Props) {
  const timeZone = useViewerZone()
  const isFinal = game.status === 'final'
  const isLive = game.status === 'in_progress'
  const outcomeFor = (side: Selection): 'won' | 'lost' | 'tie' | null => {
    if (!isFinal || !game.winner) return null
    if (game.winner === 'tie') return 'tie'
    return game.winner === side ? 'won' : 'lost'
  }

  const statusLine = isFinal
    ? game.winner === 'tie' ? 'FINAL — TIE (voided)' : 'FINAL'
    : isLive
      ? fmtPeriod(game.period, game.clock) || 'LIVE'
      : game.status === 'postponed'
        ? 'POSTPONED'
        : game.status === 'canceled'
          ? 'CANCELED'
          : fmtWeekdayClock(game.kickoff_at, timeZone)

  return (
    <div className={cn('rounded-md border border-rule bg-paper p-3 shadow-sheet', saving && 'opacity-70')} aria-busy={saving || undefined}>
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className={cn('font-semibold uppercase tracking-[0.05em]', isLive ? 'text-stamp' : 'text-ink-muted')}>
          {isLive && <span className="mr-1 inline-block size-1.5 rounded-full bg-stamp align-middle motion-safe:animate-pulse" />}
          {statusLine}
        </span>
        <span className="flex items-center gap-1.5 text-ink-muted">
          {game.odds_details && (
            <span className="tabular-nums" title="Line for reference only — does not affect scoring">
              {game.odds_details}
              {game.over_under != null && <span> · O/U {game.over_under}</span>}
            </span>
          )}
          {game.neutral_site && <span className="rounded-sm border border-rule px-1.5 py-0.5">Neutral</span>}
          {!editable && game.status === 'scheduled' && <Lock className="size-3" />}
        </span>
      </div>
      <div className="flex items-stretch gap-2">
        <TeamButton
          side="away"
          game={game}
          selected={selection === 'away'}
          editable={editable}
          outcome={selection === 'away' ? outcomeFor('away') : null}
          onClick={() => onSelect(selection === 'away' ? null : 'away')}
        />
        <div className="flex items-center text-xs text-ink-muted">at</div>
        <TeamButton
          side="home"
          game={game}
          selected={selection === 'home'}
          editable={editable}
          outcome={selection === 'home' ? outcomeFor('home') : null}
          onClick={() => onSelect(selection === 'home' ? null : 'home')}
        />
      </div>
      {!selection && !editable && (
        <div className="mt-2 flex items-center gap-1 text-xs text-ink-muted">
          <Minus className="size-3" /> Skipped
        </div>
      )}
    </div>
  )
}
