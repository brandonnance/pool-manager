import { cn } from '@/lib/utils'
import type { Chip } from '@/lib/bowl/board-view'

const TONE: Record<Chip['tone'], string> = {
  win: 'border-hl-green bg-hl-green',
  lose: 'border-hl-pink bg-hl-pink',
  even: 'border-rule-strong',
  pending: 'border-rule-strong',
  out: 'border-rule-strong',
  none: 'border-rule-strong text-ink-muted',
  void: 'border-rule-strong text-ink-muted',
}

/**
 * One pick on the leaderboard: the team, and what it scores as things stand. Green ahead, pink
 * behind, each with its signed margin so the color never carries the meaning alone. A playoff
 * pick whose team is already out is struck through. `roomy`: the table shows one game, so the
 * chip lays out in a row.
 */
export function PickChip({ chip, roomy = false }: { chip: Chip; roomy?: boolean }) {
  // On a white chip the struck team is muted and "out" is stamp red; on a pink chip both stay ink
  // so they keep 4.5:1.
  const plainFill = chip.tone === 'out'
  return (
    <span
      className={cn(
        'inline-flex min-h-11 items-center justify-center rounded-sm border px-0.5 text-xs font-bold leading-tight',
        roomy ? 'min-w-[76px] flex-row gap-1.5' : 'min-w-[43px] flex-col',
        TONE[chip.tone],
      )}
    >
      <b className={cn('font-bold', chip.dead && 'font-normal line-through', chip.dead && plainFill && 'text-ink-muted')}>{chip.abbr}</b>
      {chip.text && (
        <small className={cn(roomy ? 'text-sm' : 'text-xs', chip.dead && plainFill ? 'font-bold text-stamp' : 'font-normal')}>{chip.text}</small>
      )}
    </span>
  )
}
