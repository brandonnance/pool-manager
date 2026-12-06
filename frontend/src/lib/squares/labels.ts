import { isBowlSeason } from './event-types'

interface SqPoolKind {
  mode: string | null
  event_type: string | null
}

/** The format line shown above a squares pool's name ("NFL playoff squares"). */
export function squaresFormatLabel(sqPool: SqPoolKind): string {
  if (sqPool.mode === 'single_game') return 'Single-game squares'
  if (sqPool.event_type === 'march_madness') return 'March Madness squares'
  if (isBowlSeason(sqPool.event_type)) return 'Bowl season squares'
  return 'NFL playoff squares'
}

/** The event a squares pool covers, for the commissioner's settings card. */
export function squaresEventName(sqPool: SqPoolKind): string {
  if (sqPool.mode === 'single_game') return 'Single Game'
  if (sqPool.event_type === 'march_madness') return 'March Madness'
  if (isBowlSeason(sqPool.event_type)) return 'Bowl Season'
  return 'NFL Playoffs'
}
