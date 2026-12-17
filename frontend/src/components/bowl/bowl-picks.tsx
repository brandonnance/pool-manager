import { Fragment, useMemo } from 'react'
import type { SheetGame } from '@/lib/bowl/entry-rules'
import type { TeamSnap } from '@/lib/bowl/bracket'
import { bowlDays, bowlPicked, kickoffLabel, targetId } from '@/lib/bowl/sheet-view'
import { useViewerZone } from '@/components/local-time'
import { TeamButton } from './team-button'

const rankTag = (t: TeamSnap | null) => (t?.rank ? `#${t.rank}` : undefined)

/**
 * Every bowl under its day heading, in the viewer's time, one column on phones and two from 700px.
 * Tapping a team picks it; tapping the picked team again clears the game.
 */
export function BowlPicks({
  bowls,
  picks,
  onPick,
  errors,
}: {
  bowls: SheetGame[]
  picks: Record<string, string>
  onPick: (gameId: string, teamId: string) => void
  /** The server's message for a game (game id -> message), shown under it. */
  errors?: Record<string, string>
}) {
  const timeZone = useViewerZone()
  const days = useMemo(() => bowlDays(bowls, timeZone), [bowls, timeZone])

  return (
    <div className="grid grid-cols-1 min-[700px]:grid-cols-2 min-[700px]:gap-x-8">
      {days.map(day => (
        <Fragment key={day.key}>
          <h3 className="col-span-full border-b border-rule-strong pb-1.5 pt-4 text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
            {day.label}
          </h3>
          {day.games.map(g => (
            <BowlGame key={g.id} game={g} timeZone={timeZone} picks={picks} error={errors?.[g.id]} onPick={onPick} />
          ))}
        </Fragment>
      ))}
    </div>
  )
}

function BowlGame({
  game,
  timeZone,
  picks,
  error,
  onPick,
}: {
  game: SheetGame
  timeZone: string
  picks: Record<string, string>
  error?: string
  onPick: (gameId: string, teamId: string) => void
}) {
  const id = targetId({ kind: 'bowl', gameId: game.id })
  const nameId = `${id}-name`
  const errorId = `${id}-error`
  const pick = picks[game.id]
  const picked = bowlPicked(picks, game)
  const side = (team: TeamSnap | null) => (
    <TeamButton
      team={team}
      tag={rankTag(team)}
      selected={!!team && pick === team.id}
      onPick={team ? () => onPick(game.id, team.id) : undefined}
    />
  )

  return (
    <div
      id={id}
      role="group"
      aria-labelledby={nameId}
      aria-describedby={error ? errorId : undefined}
      className="min-w-0 border-b border-rule py-3"
    >
      <div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
        <p className="min-w-0">
          <span id={nameId} className="font-bold text-ink">{game.name}</span>
          {!picked && <span className="font-bold text-stamp"> · pick one</span>}
        </p>
        <span className="shrink-0 text-ink-muted tabular-nums">{kickoffLabel(game, timeZone)}</span>
      </div>
      {/* Away on the left, home on the right, as the matchup is written ("Away at Home"). */}
      <div className="grid grid-cols-2 gap-2">
        {side(game.away)}
        {side(game.home)}
      </div>
      {game.odds_details && <p className="mt-1.5 text-xs text-ink-muted">Line: {game.odds_details}</p>}
      {error && <p id={errorId} className="mt-1.5 text-sm text-stamp">{error}</p>}
    </div>
  )
}
