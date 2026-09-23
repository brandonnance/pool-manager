/** The format line shown above a squares pool's name ("NFL playoff squares"). */
export function squaresFormatLabel(sqPool: { mode: string | null; event_type: string | null }): string {
  if (sqPool.mode === 'single_game') return 'Single-game squares'
  if (sqPool.event_type === 'march_madness') return 'March Madness squares'
  return 'NFL playoff squares'
}
