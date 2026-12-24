'use client'

import { cn } from '@/lib/utils'
import type { WinningRound } from '@/lib/squares'

// Canonical definition lives in lib/squares/types.ts
export type { WinningRound }

/**
 * How a winning square is marked on the sheet (DESIGN.md → Squares Grid):
 * - fill: highlighter color behind the name (never yellow — yellow is "you")
 * - split: a square that won forward and reverse, highlighted diagonally in both
 * - reverse: a folded corner, so reverse wins don't rely on color alone
 * - final: circled in red marker
 */
type Highlighter = 'pink' | 'green' | 'blue' | 'orange' | 'violet'

interface Mark {
  fill: Highlighter
  split?: Highlighter
  reverse?: boolean
  final?: boolean
}

const FORWARD: Mark = { fill: 'green' }
const REVERSE: Mark = { fill: 'pink', reverse: true }
const BOTH: Mark = { fill: 'green', split: 'pink' }

export const MARKS: Record<Exclude<WinningRound, null>, Mark> = {
  // NFL playoffs: one highlighter per round, the Super Bowl circled
  wild_card: { fill: 'orange' },
  divisional: { fill: 'green' },
  conference: { fill: 'blue' },
  super_bowl_halftime: { fill: 'pink' },
  super_bowl: { fill: 'violet', final: true },
  single_game: FORWARD,
  // March Madness rounds, the championship circled
  mm_r64: { fill: 'blue' },
  mm_r32: { fill: 'orange' },
  mm_s16: { fill: 'green' },
  mm_e8: { fill: 'pink' },
  mm_f4: { fill: 'violet' },
  mm_final: { fill: 'violet', final: true },
  // Bowl season: every bowl one color, each playoff round its own, the title game circled
  cfb_bowl: { fill: 'blue' },
  cfp_r1: { fill: 'orange' },
  cfp_qf: { fill: 'green' },
  cfp_sf: { fill: 'pink' },
  cfp_final_halftime: { fill: 'pink' },
  cfp_final: { fill: 'violet', final: true },
  // Every-score / quarter squares: forward, reverse, both; the final score circled
  score_change_forward: FORWARD,
  score_change_reverse: REVERSE,
  score_change_both: BOTH,
  score_change_final: { ...FORWARD, final: true },
  score_change_final_reverse: { ...REVERSE, final: true },
  score_change_final_both: { ...BOTH, final: true },
  hybrid_q1: FORWARD,
  hybrid_q1_reverse: REVERSE,
  hybrid_q1_both: BOTH,
  hybrid_halftime: FORWARD,
  hybrid_halftime_reverse: REVERSE,
  hybrid_halftime_both: BOTH,
  hybrid_q3: FORWARD,
  hybrid_q3_reverse: REVERSE,
  hybrid_q3_both: BOTH,
  hybrid_final: { ...FORWARD, final: true },
  hybrid_final_reverse: { ...REVERSE, final: true },
  hybrid_final_both: { ...BOTH, final: true },
}

function markBackground(mark: Mark): React.CSSProperties {
  if (mark.split) {
    return {
      background: `linear-gradient(135deg, var(--hl-${mark.fill}) 50%, var(--hl-${mark.split}) 50%)`,
    }
  }
  return { background: `var(--hl-${mark.fill})` }
}

/** The red marker circle drawn around a final-score square. */
function MarkerCircle() {
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="pointer-events-none absolute inset-[3px] z-20 overflow-visible"
    >
      <ellipse
        cx="50"
        cy="50"
        rx="47"
        ry="44"
        transform="rotate(-6 50 50)"
        fill="none"
        stroke="var(--stamp)"
        strokeWidth="2.25"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

/** Folded corner marking a reverse win. */
function DogEar() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute right-0 top-0 z-10 size-2.5 sm:size-3"
      style={{ background: 'linear-gradient(225deg, var(--ink-muted) 50%, transparent 50%)' }}
    />
  )
}

/** Legend swatch drawn with the exact same marks as the grid. */
export function MarkSwatch({ mark, className }: { mark: Mark | 'open' | 'claimed' | 'unverified'; className?: string }) {
  const base = cn('relative inline-block size-5 shrink-0 overflow-hidden rounded-[2px] border border-rule-strong', className)
  if (mark === 'open') {
    return <span aria-hidden="true" className={cn(base, 'bg-paper-shade')} />
  }
  if (mark === 'claimed') {
    return <span aria-hidden="true" className={cn(base, 'bg-paper')} />
  }
  if (mark === 'unverified') {
    return (
      <span
        aria-hidden="true"
        className={cn(base, 'bg-paper')}
        style={{ background: 'linear-gradient(135deg, var(--paper) 42%, var(--stamp) 42%, var(--stamp) 58%, var(--paper) 58%)' }}
      />
    )
  }
  return (
    <span aria-hidden="true" className={base} style={markBackground(mark)}>
      {mark.reverse && <DogEar />}
      {mark.final && <MarkerCircle />}
    </span>
  )
}

// "Brandon Nance" -> "BN", "Brandon" -> "Br"
export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2)
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export interface SquareCellProps {
  rowIndex: number
  colIndex: number
  participantName: string | null
  verified: boolean
  isCommissioner: boolean
  winningRound: WinningRound
  isLiveWinning?: boolean // Pulsing animation for in-progress game
  isHighlighted?: boolean // Highlight squares for selected participant (public view)
  isLoading?: boolean
  mobileInitials?: boolean // Below sm, show initials instead of (truncated) full name
  twoLineNames?: boolean // A 5×5 square has room for a name on two lines
  onClick?: () => void
  className?: string
}

export function SquareCell({
  rowIndex,
  colIndex,
  participantName,
  verified,
  isCommissioner,
  winningRound,
  isLiveWinning = false,
  isHighlighted = false,
  isLoading = false,
  mobileInitials = false,
  twoLineNames = false,
  onClick,
  className,
}: SquareCellProps) {
  const mark = winningRound ? MARKS[winningRound] : null
  const isAssigned = participantName !== null
  const gridNumber = `${rowIndex}${colIndex}`
  const isUnverified = isCommissioner && isAssigned && !verified

  const state = mark ? 'winner' : !isAssigned ? 'open' : isUnverified ? 'unverified' : 'claimed'

  const surface = mark
    ? undefined
    : !isAssigned
      ? 'bg-paper-shade'
      : isHighlighted
        ? 'bg-hl-yellow'
        : 'bg-paper'

  const textClasses = !isAssigned
    ? 'numeral text-sm sm:text-base text-ink-muted'
    : cn(twoLineNames ? 'line-clamp-2 px-1 text-center leading-tight [overflow-wrap:anywhere] sm:text-sm' : 'truncate px-0.5', mark || isHighlighted ? 'font-bold text-ink' : 'font-medium text-ink', isUnverified && 'text-stamp')

  const displayText = isAssigned ? participantName : gridNumber
  // Commissioner can always click, public view can click assigned squares for tooltip
  const isClickable = !isLoading && (isCommissioner || isAssigned)
  const title = isAssigned
    ? isCommissioner
      ? `${participantName} - ${verified ? 'Verified' : 'Not Verified'} - Click to edit`
      : participantName
    : isCommissioner
      ? `Square ${gridNumber} - Click to assign`
      : `Square ${gridNumber} - Available`

  return (
    <button
      type="button"
      onClick={isClickable ? onClick : undefined}
      disabled={!isClickable}
      title={title}
      aria-label={title}
      data-state={state}
      data-mark={mark ? (mark.split ? 'both' : mark.reverse ? 'reverse' : 'forward') : undefined}
      data-final={mark?.final ? 'true' : undefined}
      data-highlighted={isHighlighted ? 'true' : undefined}
      style={mark ? markBackground(mark) : undefined}
      className={cn(
        // The grid's lines are the gaps between squares. Stretched, a square fills its row exactly; left to its
        // own aspect ratio it can be a hair shorter than its neighbours, and the line under it draws twice as thick.
        'relative flex aspect-square items-center justify-center self-stretch justify-self-stretch overflow-hidden text-xs transition-[filter]',
        surface,
        // "You" stays outlined in ink even when the square is also a winner
        isHighlighted && 'shadow-[inset_0_0_0_2px_var(--ink)]',
        isClickable && 'cursor-pointer hover:brightness-95',
        !isClickable && 'cursor-default',
        isLoading && 'animate-pulse cursor-wait',
        isLiveWinning && 'animate-live-winner',
        className
      )}
      data-row={rowIndex}
      data-col={colIndex}
    >
      {/* Red diagonal stripe for unverified commissioner view - always on top */}
      {isUnverified && (
        <div
          className="pointer-events-none absolute inset-0 z-20"
          style={{
            background: 'linear-gradient(135deg, transparent 45%, rgb(193 53 43 / 0.45) 45%, rgb(193 53 43 / 0.45) 55%, transparent 55%)',
          }}
        />
      )}
      {mark?.reverse && <DogEar />}
      {mark?.final && <MarkerCircle />}

      {isLoading ? (
        <span className="size-2 rounded-full bg-ink-muted/50" />
      ) : mobileInitials && isAssigned && participantName ? (
        <>
          <span className={cn(textClasses, 'relative z-10 px-0 text-clip whitespace-nowrap max-[374px]:text-[10px] sm:hidden')}>
            {getInitials(participantName)}
          </span>
          <span className={cn(textClasses, 'relative z-10 hidden sm:inline')}>
            {participantName}
          </span>
        </>
      ) : (
        <span className={cn(textClasses, 'relative z-10')}>{displayText}</span>
      )}
    </button>
  )
}
