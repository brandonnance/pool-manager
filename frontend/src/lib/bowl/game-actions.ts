// Bowl Buster game changes with entries in: confirming a held change, voiding after the lock.
// Pure: no I/O. The settings route applies what these return, in the order `clearFirst` says.
//
// A pick counts only while its team is one of the game's two current teams, so the picks a plan
// deletes are cleanup, not what makes the scoring right: no transaction is needed.

import type { Database, Json } from '@/types/database'
import { normalizeEntryName } from './entry-rules'
import { asTeam, earliestIncludedKickoff, type BowlGameRow, type BowlPoolRow, type PendingChange } from './sync'

export const NOTHING_PENDING_ERROR = 'Nothing is waiting on this game.'
export const CHANGED_AGAIN_ERROR = 'This changed again. Look at it and confirm again.'
export const TEAMS_NOT_KNOWN_ERROR = "ESPN hasn't named both teams yet. Wait for them, or drop the game."
export const PLAYOFF_CANCEL_ERROR = "A playoff game can't be dropped."
export const VOID_BEFORE_LOCK_ERROR = 'Before the lock, drop the game instead.'
export const VOID_REASON_ERROR = 'Say why in 3 to 120 characters.'
export const VOID_REASON_TEAMS = 'Teams changed after the lock'
export const VOID_REASON_CANCELED = 'Canceled'

/** What the commissioner was looking at when they pressed confirm. */
export type SeenChange = { kind: 'team_change'; home: string | null; away: string | null } | { kind: 'canceled' }

export const seenOf = (p: PendingChange): SeenChange =>
  p.kind === 'canceled'
    ? { kind: 'canceled' }
    : { kind: 'team_change', home: p.home_team?.id ?? null, away: p.away_team?.id ?? null }

function sameSeen(seen: unknown, want: SeenChange): boolean {
  if (!seen || typeof seen !== 'object' || Array.isArray(seen)) return false
  const s = seen as Record<string, unknown>
  if (s.kind !== want.kind) return false
  if (want.kind === 'canceled') return true
  return s.home === want.home && s.away === want.away
}

type GamePatch = Database['public']['Tables']['bowl_games']['Update']

export type GameActionPlan =
  | { ok: false; status: number; error: string }
  | {
      ok: true
      patch: GamePatch
      clearPicks: 'none' | 'all' | { teamIds: string[] } // which of this game's picks to delete
      clearFirst: boolean // true: delete the picks, then patch the row; false: patch, then delete
      lockAt: string | null | undefined // as planSetIncluded: undefined = leave lock_at alone
    }

const refuse = (status: number, error: string) => ({ ok: false, status, error }) as const
const isLocked = (pool: Pick<BowlPoolRow, 'lock_at'>, now: Date) =>
  !!pool.lock_at && now.getTime() >= Date.parse(pool.lock_at)

/** Confirm the held change the commissioner was looking at (`seen`), as it applies before or after the lock. */
export function planConfirmChange(args: {
  pool: Pick<BowlPoolRow, 'lock_at' | 'lock_at_override'>
  games: BowlGameRow[]
  gameId: string
  seen: unknown
  now: Date
}): GameActionPlan {
  const game = args.games.find(g => g.id === args.gameId)
  if (!game) return refuse(404, 'Game not found')
  const pending = game.pending_change ? (game.pending_change as unknown as PendingChange) : null
  if (!pending) return refuse(409, NOTHING_PENDING_ERROR)
  if (!sameSeen(args.seen, seenOf(pending))) return refuse(409, CHANGED_AGAIN_ERROR)
  const locked = isLocked(args.pool, args.now)
  const isBowl = game.round === 'bowl'

  if (pending.kind === 'canceled') {
    if (!isBowl) return refuse(409, PLAYOFF_CANCEL_ERROR)
    if (locked) {
      return { ok: true, patch: { voided: true, void_reason: VOID_REASON_CANCELED, pending_change: null }, clearPicks: 'none', clearFirst: false, lockAt: undefined }
    }
    const after = args.games.map(g => (g.id === game.id ? { ...g, included: false } : g))
    return {
      ok: true,
      patch: { included: false, pending_change: null },
      clearPicks: 'all',
      clearFirst: false,
      lockAt: args.pool.lock_at_override ? undefined : earliestIncludedKickoff(after),
    }
  }

  const teams = { home_team: pending.home_team as unknown as Json, away_team: pending.away_team as unknown as Json }
  if (!isBowl) {
    return { ok: true, patch: { ...teams, pending_change: null }, clearPicks: 'none', clearFirst: false, lockAt: undefined }
  }
  if (locked) {
    return { ok: true, patch: { voided: true, void_reason: VOID_REASON_TEAMS, pending_change: null }, clearPicks: 'none', clearFirst: false, lockAt: undefined }
  }
  if (!pending.home_team || !pending.away_team) return refuse(409, TEAMS_NOT_KNOWN_ERROR)
  const keep = new Set([pending.home_team.id, pending.away_team.id])
  const teamIds = [asTeam(game.home_team), asTeam(game.away_team)].flatMap(t => (t && !keep.has(t.id) ? [t.id] : []))
  return {
    ok: true,
    patch: { ...teams, pending_change: null, reopened_at: args.now.toISOString() },
    clearPicks: { teamIds },
    clearFirst: true,
    lockAt: undefined,
  }
}

/** Void a bowl after the lock, with the reason people will see. */
export function planVoid(args: {
  pool: Pick<BowlPoolRow, 'lock_at'>
  games: BowlGameRow[]
  gameId: string
  reason: unknown
  now: Date
}): GameActionPlan {
  const game = args.games.find(g => g.id === args.gameId)
  if (!game) return refuse(404, 'Game not found')
  if (game.round !== 'bowl') return refuse(400, 'Only bowl games can be voided')
  if (!isLocked(args.pool, args.now)) return refuse(409, VOID_BEFORE_LOCK_ERROR)
  const reason = typeof args.reason === 'string' && args.reason.length <= 400 ? normalizeEntryName(args.reason) : ''
  if (reason.length < 3 || reason.length > 120) return refuse(400, VOID_REASON_ERROR)
  return { ok: true, patch: { voided: true, void_reason: reason, pending_change: null }, clearPicks: 'none', clearFirst: false, lockAt: undefined }
}

/** Take a void back (after the lock only: before it a void can't exist). */
export function planUnvoid(args: {
  pool: Pick<BowlPoolRow, 'lock_at'>
  games: BowlGameRow[]
  gameId: string
  now: Date
}): GameActionPlan {
  const game = args.games.find(g => g.id === args.gameId)
  if (!game) return refuse(404, 'Game not found')
  if (!game.voided) return refuse(409, "That game isn't voided.")
  if (!isLocked(args.pool, args.now)) return refuse(409, "The pool isn't locked.")
  return { ok: true, patch: { voided: false, void_reason: null }, clearPicks: 'none', clearFirst: false, lockAt: undefined }
}
