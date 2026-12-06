/** '1 entry', '25 entries'. */
export const entriesText = (n: number): string => `${n} ${n === 1 ? 'entry' : 'entries'}`

export interface Section<R> {
  key: 'mine' | 'all'
  /** A group heading row ('Your entries', 'Everyone · 25 entries'), or none. */
  label: string | null
  rows: R[]
}

/**
 * How the leaderboard and the full sheet group their rows (given in rank order). While searching:
 * the matches alone. Else, with entries marked as yours: `Your entries` first, then
 * `Everyone · N entries` with every entry, yours included. Else every entry.
 */
export function groupRows<R extends { entryId: string }>(
  rows: R[],
  { searching, matched, mine }: { searching: boolean; matched: ReadonlySet<string>; mine: readonly string[] },
): Section<R>[] {
  if (searching) return [{ key: 'all', label: null, rows: rows.filter(r => matched.has(r.entryId)) }]
  if (mine.length === 0) return [{ key: 'all', label: null, rows }]
  const mineSet = new Set(mine)
  return [
    { key: 'mine', label: 'Your entries', rows: rows.filter(r => mineSet.has(r.entryId)) },
    { key: 'all', label: `Everyone · ${entriesText(rows.length)}`, rows },
  ]
}
