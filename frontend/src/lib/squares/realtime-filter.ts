import type { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js'

/** Supabase Realtime accepts at most 100 values in an `in` filter. */
export const MAX_REALTIME_IN_VALUES = 100

/**
 * The server-side Realtime filter for a table keyed by game (`sq_winners` has
 * no pool column): `sq_game_id=in.(a,b,...)`. Null for a pool with no games
 * (there is nothing to listen for, and `in.()` is not a filter) or with more
 * games than Realtime accepts.
 */
export function gameIdsFilter(gameIds: readonly string[]): string | null {
  if (gameIds.length === 0 || gameIds.length > MAX_REALTIME_IN_VALUES) return null
  return `sq_game_id=in.(${gameIds.join(',')})`
}

/**
 * Listen on `channel` to the winners or score changes of one pool's games, so a
 * public page no longer receives every pool's rows as they are written.
 *
 * Inserts and updates are filtered by the server. Deletes are not: Realtime
 * filters a delete only on a table whose replica identity is full, and a delete
 * carries nothing but the row's id, which the handlers ignore unless they hold
 * it. A pool with more than 100 games listens to the whole table, as the page
 * did before, and the handler's own check on the game id keeps other pools out.
 * No games: no listener.
 */
export function onPoolGameRows<T extends Record<string, unknown>>(
  channel: RealtimeChannel,
  table: 'sq_winners' | 'sq_score_changes',
  gameIds: readonly string[],
  handler: (payload: RealtimePostgresChangesPayload<T>) => void
): RealtimeChannel {
  if (gameIds.length === 0) return channel
  const filter = gameIdsFilter(gameIds)
  if (!filter) {
    return channel.on('postgres_changes', { event: '*', schema: 'public', table }, handler)
  }
  return channel
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter }, handler)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter }, handler)
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table }, handler)
}
