import type { BoardPayload } from '@/lib/desperation/types'
import { PLAYOFF_PLACES } from '@/lib/desperation/playoff'

/**
 * One line above the playoff week's picks: is this player in the playoff, or picking for
 * fun? Everyone may pick that week, so nothing else on the Picks tab would tell them.
 */
export function PlayoffNote({ board }: { board: BoardPayload }) {
  const { week, seasonWeek, playoffWeek, finish } = board
  const me = board.entries.find((e) => e.isMe)
  if (!me || week.week_number !== playoffWeek || week.status === 'final') return null

  return (
    <p className="rounded-md border border-dashed border-field bg-paper-shade p-3 text-sm text-ink-muted">
      {!finish ? (
        <>
          The top {PLAYOFF_PLACES} after Week {seasonWeek}, ties included, play for the Week {playoffWeek} playoff and start from zero.
          Everyone else can pick for fun.
        </>
      ) : finish.playoffIds.includes(me.id) ? (
        <>
          <span className="font-semibold text-ink">You&apos;re in the Week {playoffWeek} playoff.</span> Everyone in it starts from zero.
        </>
      ) : (
        <>
          <span className="font-semibold text-ink">You&apos;re picking Week {playoffWeek} for fun.</span> The playoff is between the
          top {PLAYOFF_PLACES} after Week {seasonWeek}.
        </>
      )}
    </p>
  )
}
