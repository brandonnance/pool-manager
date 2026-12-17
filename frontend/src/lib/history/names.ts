/** How many names a line gives before it counts the rest. */
const SHOWN = 3

/** "Ann", "Ann and Bob", "Ann, Bob, Cy and 2 more". Each name once; someone with no name is left to the count beside it. */
export function pickListNames(all: Array<string | null>): string {
  const names = [...new Set(all.filter((n): n is string => !!n))]
  const shown = names.slice(0, SHOWN)
  const rest = names.length - shown.length
  const parts = rest > 0 ? [...shown, `${rest} more`] : shown
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}
