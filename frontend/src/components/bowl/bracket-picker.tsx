import { useMemo } from 'react'
import type { SheetGame } from '@/lib/bowl/entry-rules'
import type { Seeds, Slot, SlotPicks } from '@/lib/bowl/bracket'
import { bracketView, pickSlot, targetId, type BracketGameView } from '@/lib/bowl/sheet-view'
import { useViewerZone } from '@/components/local-time'
import { TeamButton } from './team-button'

/** The tap behind a change: which game, which team. */
export interface BracketPick { slot: Slot; teamId: string }

/**
 * The 12-team playoff: Round 1, quarterfinals, semifinals, championship, with paired games
 * next to each other. Stacked rounds on phones (two games a row from 700px); four columns
 * from 900px. Picking a team moves it forward; changing a pick clears only the later picks
 * that relied on the old team, and tapping the picked team clears it.
 */
export function BracketPicker({
  seeds,
  playoff,
  picks,
  onChange,
  errors,
}: {
  seeds: Seeds
  playoff: SheetGame[]
  picks: SlotPicks
  /**
   * `next` is the bracket after the tap, computed from `picks`. A parent whose own state may be
   * newer than `picks` (the entry sheet, before its saved draft loads) should apply `pick` to
   * that state with `pickSlot` instead.
   */
  onChange: (next: SlotPicks, pick: BracketPick) => void
  /** The server's message for a bracket game, shown under it. */
  errors?: Partial<Record<Slot, string>>
}) {
  const timeZone = useViewerZone()
  const rounds = useMemo(() => bracketView(seeds, playoff, picks, timeZone), [seeds, playoff, picks, timeZone])

  return (
    <div className="min-[900px]:grid min-[900px]:grid-cols-4 min-[900px]:gap-x-5">
      {rounds.map(round => (
        <div key={round.title} className="flex min-w-0 flex-col">
          <h3 className="border-b border-rule-strong pb-1.5 pt-4 text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
            {round.title}
          </h3>
          <div className="grid grid-cols-1 min-[700px]:grid-cols-2 min-[700px]:gap-x-8 min-[900px]:flex min-[900px]:flex-1 min-[900px]:flex-col min-[900px]:justify-around">
            {round.games.map(game => (
              <BracketGame
                key={game.slot}
                game={game}
                error={errors?.[game.slot]}
                onPick={teamId => onChange(pickSlot(seeds, picks, game.slot, teamId), { slot: game.slot, teamId })}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function BracketGame({ game, error, onPick }: { game: BracketGameView; error?: string; onPick: (teamId: string) => void }) {
  const id = targetId({ kind: 'slot', slot: game.slot })
  const labelId = `${id}-label`
  const errorId = `${id}-error`

  return (
    <div
      id={id}
      role="group"
      aria-labelledby={labelId}
      aria-describedby={error ? errorId : undefined}
      className="min-w-0 border-b border-rule py-2.5 min-[900px]:border-b-0"
    >
      <p className="mb-1.5 text-xs text-ink-muted">
        <span id={labelId}>{game.label}</span>
        {!game.pick && <span className="font-bold text-stamp"> · pick one</span>}
      </p>
      <div className="space-y-1">
        {game.sides.map(({ team, seed, placeholder }, i) => (
          <TeamButton
            key={i}
            team={team}
            tag={seed ? String(seed) : undefined}
            selected={!!team && game.pick === team.id}
            placeholder={placeholder}
            onPick={team ? () => onPick(team.id) : undefined}
          />
        ))}
      </div>
      {game.line && <p className="mt-1.5 text-xs text-ink-muted">Line: {game.line}</p>}
      {error && <p id={errorId} className="mt-1.5 text-sm text-stamp">{error}</p>}
    </div>
  )
}
