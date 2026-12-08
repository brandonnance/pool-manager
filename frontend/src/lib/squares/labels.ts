import { postseasonKind } from './bowl-season'
import { isBowlSeason } from './event-types'

interface SqPoolKind {
  mode: string | null
  event_type: string | null
}

/** Enough of a pool's games to tell a playoff-only college pool from a bowl-season one. */
type KindGames = Array<{ round: string; included?: boolean | null }> | null

/**
 * The format line shown above a squares pool's name ("NFL playoff squares").
 *
 * A college postseason pool is named by the games that count in it: only
 * playoff games reads as a College Football Playoff pool, any bowl as a
 * bowl-season pool. Before it has games (or when the caller has none to give)
 * the label promises neither.
 */
export function squaresFormatLabel(sqPool: SqPoolKind, games?: KindGames): string {
  if (sqPool.mode === 'single_game') return 'Single-game squares'
  if (sqPool.event_type === 'march_madness') return 'March Madness squares'
  if (isBowlSeason(sqPool.event_type)) {
    const kind = postseasonKind(games)
    if (kind === 'playoff') return 'College Football Playoff squares'
    return kind === 'bowl_season' ? 'Bowl season squares' : 'College football squares'
  }
  return 'NFL playoff squares'
}

/** The event a squares pool covers, for the commissioner's settings card. */
export function squaresEventName(sqPool: SqPoolKind, games?: KindGames): string {
  if (sqPool.mode === 'single_game') return 'Single Game'
  if (sqPool.event_type === 'march_madness') return 'March Madness'
  if (isBowlSeason(sqPool.event_type)) {
    const kind = postseasonKind(games)
    if (kind === 'playoff') return 'College Football Playoff'
    return kind === 'bowl_season' ? 'Bowl Season' : 'College Football Postseason'
  }
  return 'NFL Playoffs'
}
