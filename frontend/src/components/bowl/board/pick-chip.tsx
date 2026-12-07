import { cn } from '@/lib/utils'
import type { Chip } from '@/lib/bowl/board-view'

/**
 * What fills behind a pick, on the leaderboard's chips and the full sheet's cells alike: green
 * ahead, pink behind (highlighter fills behind ink); no pick and a voided game are muted.
 */
export const PICK_TONE: Record<Chip['tone'], string> = {
  win: 'bg-hl-green',
  lose: 'bg-hl-pink',
  even: '',
  pending: '',
  out: '',
  none: 'text-ink-muted',
  void: 'text-ink-muted',
}

export interface PickMarks {
  readonly team: string
  readonly points: string
}

const ALIVE: PickMarks = { team: 'font-bold', points: 'font-normal' }
// On a white fill the struck team is muted and "out" is stamp red; on a pink fill both stay ink
// so they keep 4.5:1.
const STRUCK: PickMarks = { team: 'font-normal line-through', points: 'font-normal' }
const OUT: PickMarks = { team: 'font-normal line-through text-ink-muted', points: 'font-bold text-stamp' }

/** How a pick's team and its points text are inked. A playoff pick whose team is already out is struck through. */
export function pickMarks(chip: Chip): PickMarks {
  if (!chip.dead) return ALIVE
  return chip.tone === 'out' ? OUT : STRUCK
}

const BORDER: Record<Chip['tone'], string> = {
  win: 'border-hl-green',
  lose: 'border-hl-pink',
  even: 'border-rule-strong',
  pending: 'border-rule-strong',
  out: 'border-rule-strong',
  none: 'border-rule-strong',
  void: 'border-rule-strong',
}

/**
 * One pick on the leaderboard: the team, and what it scores as things stand. Green ahead, pink
 * behind, each with its signed margin so the color never carries the meaning alone. A playoff
 * pick whose team is already out is struck through. `roomy`: the table shows one game, so the
 * chip lays out in a row.
 */
export function PickChip({ chip, roomy = false }: { chip: Chip; roomy?: boolean }) {
  const marks = pickMarks(chip)
  return (
    <span
      className={cn(
        'inline-flex min-h-11 items-center justify-center rounded-sm border px-0.5 text-xs font-bold leading-tight',
        roomy ? 'min-w-[76px] flex-row gap-1.5' : 'min-w-[43px] flex-col',
        BORDER[chip.tone],
        PICK_TONE[chip.tone],
      )}
    >
      <b className={marks.team}>{chip.abbr}</b>
      {chip.text && <small className={cn(roomy ? 'text-sm' : 'text-xs', marks.points)}>{chip.text}</small>}
    </span>
  )
}

/**
 * The same pick in one line (`NAVY +18`), about 28px tall, for the phone layout that stacks the
 * chips under the entry name. Not a tap target (the row is). No column header sits above it there,
 * so it names its game for screen readers.
 */
export function CompactPickChip({ chip, title }: { chip: Chip; title: string }) {
  const marks = pickMarks(chip)
  return (
    <span
      className={cn(
        'inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 text-xs font-bold leading-none',
        BORDER[chip.tone],
        PICK_TONE[chip.tone],
      )}
    >
      <span className="sr-only">{`${title}: `}</span>
      <b className={marks.team}>{chip.abbr}</b>
      {chip.text && <span className={marks.points}>{chip.text}</span>}
    </span>
  )
}
