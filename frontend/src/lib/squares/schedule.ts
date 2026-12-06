/**
 * Kickoff dates and times for squares game lists. Everything is shown in
 * Central time, the pool's home time zone, wherever the viewer or server is.
 */

const CENTRAL = 'America/Chicago'

const dayKeyFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: CENTRAL,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const dayLabelFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: CENTRAL,
  weekday: 'long',
  month: 'long',
  day: 'numeric',
})
const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: CENTRAL,
  hour: 'numeric',
  minute: '2-digit',
})

/** "2026-12-19": the Central calendar day a game kicks off, for grouping and sorting. */
export function centralDayKey(iso: string): string {
  return dayKeyFormat.format(new Date(iso))
}

/** "Saturday, December 19" */
export function formatCentralDay(iso: string): string {
  return dayLabelFormat.format(new Date(iso))
}

/** "6:30 PM CT" */
export function formatCentralTime(iso: string): string {
  return `${timeFormat.format(new Date(iso))} CT`
}

export interface GameDay<T> {
  /** Central day key, or null for games with no kickoff time yet */
  key: string | null
  label: string
  games: T[]
}

export const NO_DATE_LABEL = 'Date to be announced'

/**
 * Group games by Central kickoff day, in order, each day's games by kickoff.
 * Games with no kickoff time are kept, in a last group: no game is dropped.
 */
export function groupGamesByDay<T extends { game_time: string | null; display_order?: number | null }>(
  games: T[]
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
    const key = centralDayKey(game.game_time)
    const last = days[days.length - 1]
    if (last && last.key === key) last.games.push(game)
    else days.push({ key, label: formatCentralDay(game.game_time), games: [game] })
  }
  if (undated.length > 0) days.push({ key: null, label: NO_DATE_LABEL, games: undated })
  return days
}

/** Today's Central day key. */
export function centralToday(now: Date = new Date()): string {
  return dayKeyFormat.format(now)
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
