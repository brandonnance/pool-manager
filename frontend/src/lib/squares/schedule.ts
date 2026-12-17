/** Squares game lists: which day a game sits under, and which day comes first. */
import { dayKey, fmtLongDay } from '@/lib/display-time'

export interface GameDay<T> {
  /** Day key (`dayKey`), or null for games with no kickoff time yet */
  key: string | null
  label: string
  games: T[]
}

export const NO_DATE_LABEL = 'Date to be announced'

/**
 * Group games by kickoff day in `timeZone`, in order, each day's games by kickoff.
 * Games with no kickoff time are kept, in a last group: no game is dropped.
 */
export function groupGamesByDay<T extends { game_time: string | null; display_order?: number | null }>(
  games: T[],
  timeZone: string
): GameDay<T>[] {
  const order = (g: T) => g.display_order ?? Number.MAX_SAFE_INTEGER
  const dated = games
    .filter((g): g is T & { game_time: string } => Boolean(g.game_time))
    .sort(
      (a, b) =>
        new Date(a.game_time).getTime() - new Date(b.game_time).getTime() || order(a) - order(b)
    )
  const undated = games.filter((g) => !g.game_time).sort((a, b) => order(a) - order(b))

  const days: GameDay<T>[] = []
  for (const game of dated) {
    const key = dayKey(game.game_time, timeZone)
    const last = days[days.length - 1]
    if (last && last.key === key) last.games.push(game)
    else days.push({ key, label: fmtLongDay(game.game_time, timeZone), games: [game] })
  }
  if (undated.length > 0) days.push({ key: null, label: NO_DATE_LABEL, games: undated })
  return days
}

/**
 * The order a long game list is read in: today and later first (in date order,
 * then games with no date yet), and finished days after, most recent first, so
 * nobody scrolls past three weeks of bowls to find today's games. A past day
 * stays on top while one of its games is still being played. Every day is in
 * exactly one of the two lists.
 */
export function orderDaysForViewing<T extends { status: string | null }>(
  days: GameDay<T>[],
  todayKey: string
): { upcoming: GameDay<T>[]; earlier: GameDay<T>[] } {
  const isEarlier = (day: GameDay<T>) =>
    day.key !== null && day.key < todayKey && !day.games.some((g) => g.status === 'in_progress')
  return {
    upcoming: days.filter((d) => !isEarlier(d)),
    earlier: days.filter(isEarlier).reverse(),
  }
}
