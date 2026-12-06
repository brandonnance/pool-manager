// Bowl Buster commissioner settings: the pure decisions behind /api/bowl/settings and pool creation.
// No I/O; the route applies what these return.

import type { Json } from '@/types/database'
import { seedsComplete, type TeamSnap } from './bracket'
import { asSeeds, asTeam, earliestIncludedKickoff, type BowlGameRow, type BowlPoolRow } from './sync'
import { openEntriesBlockers } from './entry-rules'

/** The college football season a pool created `now` belongs to: August or later is this year, else last year. */
export function bowlSeasonYear(now: Date): number {
  return now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1
}

/**
 * The entry count as the rules should read it: a null count (no error, but no number) is unknown,
 * and unknown counts as having entries, the safe side (changes are held, games and seeds stay locked).
 */
export function entryCountOrSome(count: number | null): number {
  return count ?? 1
}

export const GAMES_LOCKED_ERROR = 'The pool is locked. Void the game instead.'
export const KICKED_OFF_ERROR = 'That game has already kicked off.'
export const NO_TEAMS_ERROR = "That game doesn't have both teams yet."

export type IncludeChange =
  | { allowed: false; reason: string }
  // reopens: every entry will owe a pick; clearsPicks: the game's picks are deleted
  | { allowed: true; reopens: boolean; clearsPicks: boolean }

/**
 * Whether a bowl may be added to or dropped from the games that count right now. Allowed with
 * entries in (adding reopens the sheet for everyone, dropping deletes the game's picks), but not
 * after the lock, not for a game that has kicked off, and not for one with no teams while people
 * can be entering. The one rule behind the settings route and the schedule card's Include boxes.
 */
export function includeChange(args: {
  pool: Pick<BowlPoolRow, 'entries_open' | 'lock_at'>
  game: Pick<BowlGameRow, 'round' | 'home_team' | 'away_team' | 'kickoff_at'>
  included: boolean
  entryCount: number
  now: Date
}): IncludeChange {
  const { pool, game, included, entryCount, now } = args
  if (game.round !== 'bowl') return { allowed: false, reason: 'Only bowl games can be included or dropped' }
  if (pool.lock_at && now.getTime() >= Date.parse(pool.lock_at)) return { allowed: false, reason: GAMES_LOCKED_ERROR }
  if (included) {
    if (game.kickoff_at && Date.parse(game.kickoff_at) <= now.getTime()) return { allowed: false, reason: KICKED_OFF_ERROR }
    const bothTeams = !!asTeam(game.home_team) && !!asTeam(game.away_team)
    if (!bothTeams && (pool.entries_open || entryCount > 0)) return { allowed: false, reason: NO_TEAMS_ERROR }
  }
  return { allowed: true, reopens: included && entryCount > 0, clearsPicks: !included && entryCount > 0 }
}

export type SetIncludedPlan =
  | { ok: false; status: number; error: string }
  // The game already has the asked-for state: nothing is written.
  | { ok: true; noop: true }
  // lockAt: undefined = leave lock_at alone (commissioner override); null = no included kickoff left
  | { ok: true; noop?: false; lockAt: string | null | undefined; reopens: boolean; clearsPicks: boolean }

/**
 * Decide a commissioner's include/exclude toggle: `includeChange` decides whether it is allowed,
 * and the lock time follows the earliest included kickoff unless the commissioner has overridden it.
 * A bowl already as asked (a stale page, a second commissioner) is a no-op: an add again must not
 * reset reopened_at, which would count everyone already notified as not notified.
 */
export function planSetIncluded(args: {
  pool: Pick<BowlPoolRow, 'lock_at' | 'lock_at_override' | 'entries_open'>
  games: BowlGameRow[]
  gameId: string
  included: boolean
  entryCount: number
  now: Date
}): SetIncludedPlan {
  const game = args.games.find(g => g.id === args.gameId)
  if (!game) return { ok: false, status: 404, error: 'Game not found' }
  if (game.round === 'bowl' && game.included === args.included) return { ok: true, noop: true }
  const change = includeChange({ pool: args.pool, game, included: args.included, entryCount: args.entryCount, now: args.now })
  if (!change.allowed) return { ok: false, status: game.round !== 'bowl' ? 400 : 409, error: change.reason }
  const { reopens, clearsPicks } = change
  if (args.pool.lock_at_override) return { ok: true, lockAt: undefined, reopens, clearsPicks }
  const after = args.games.map(g => (g.id === args.gameId ? { ...g, included: args.included } : g))
  return { ok: true, lockAt: earliestIncludedKickoff(after), reopens, clearsPicks }
}

export const SEEDS_LOCKED_ERROR = 'Seeds are locked once entries are in.'
export const SEEDS_OPEN_ERROR = 'Close entries before changing the seeds.'
export const SEEDS_CHANGED_ERROR = 'The seeds changed. Check them and confirm again.'
export const SEEDS_INCOMPLETE_ERROR = "The playoff field isn't set yet (need all 12 seeds)."

type Refusal = { ok: false; status: number; error: string }

/** Every team that appears on a playoff game or in the current seeds, keyed by team id. */
export function playoffTeams(
  pool: Pick<BowlPoolRow, 'playoff_seeds'>,
  games: Array<Pick<BowlGameRow, 'round' | 'home_team' | 'away_team'>>,
): TeamSnap[] {
  const byId = new Map<string, TeamSnap>()
  const add = (t: TeamSnap | null) => { if (t && t.id && !byId.has(t.id)) byId.set(t.id, t) }
  for (const g of games) {
    if (g.round === 'bowl') continue
    add(asTeam(g.home_team))
    add(asTeam(g.away_team))
  }
  for (const t of Object.values(asSeeds(pool.playoff_seeds))) add(t ?? null)
  return [...byId.values()]
}

export type SetSeedsPlan =
  | Refusal
  | { ok: true; patch: { playoff_seeds: Json; seeds_confirmed: false } }

/** Decide a commissioner's seed edit: all 12 seeds, distinct known teams, refused once entries exist. */
export function planSetSeeds(args: {
  pool: Pick<BowlPoolRow, 'playoff_seeds' | 'entries_open'>
  games: Array<Pick<BowlGameRow, 'round' | 'home_team' | 'away_team'>>
  entryCount: number
  seeds: unknown
}): SetSeedsPlan {
  if (args.entryCount > 0) return { ok: false, status: 409, error: SEEDS_LOCKED_ERROR }
  if (args.pool.entries_open) return { ok: false, status: 409, error: SEEDS_OPEN_ERROR }
  const input = args.seeds
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, status: 400, error: 'Pick a team for each of the 12 seeds.' }
  }
  const record = input as Record<string, unknown>
  const expected = Array.from({ length: 12 }, (_, i) => String(i + 1))
  const extra = Object.keys(record).filter(k => !expected.includes(k))
  if (extra.length > 0) return { ok: false, status: 400, error: 'Seeds must be numbered 1 through 12.' }

  const known = new Map(playoffTeams(args.pool, args.games).map(t => [t.id, t]))
  const used = new Set<string>()
  const out: Record<string, TeamSnap> = {}
  for (const key of expected) {
    const id = record[key]
    if (typeof id !== 'string' || !id) return { ok: false, status: 400, error: `Pick a team for seed ${key}.` }
    const team = known.get(id)
    if (!team) return { ok: false, status: 400, error: `Seed ${key} isn't a team in the playoff field.` }
    if (used.has(id)) return { ok: false, status: 400, error: `${team.name} is used for more than one seed.` }
    used.add(id)
    out[key] = { ...team, rank: Number(key) }
  }
  return { ok: true, patch: { playoff_seeds: out as unknown as Json, seeds_confirmed: false } }
}

export const SEEDS_CHANGED_WHILE_CONFIRMING_ERROR = 'The seeds changed while you were confirming. Check them and confirm again.'

/** The confirm patch carries the checked seeds, so what gets confirmed is by construction what was checked. */
export type ConfirmSeedsPlan = Refusal | { ok: true; patch: { playoff_seeds: Json; seeds_confirmed: true } | null }

/**
 * Confirm the seeds the commissioner was looking at (`shown`: seed number -> team id).
 * Refused if they differ from what is stored. Nothing to write when already confirmed.
 */
export function planConfirmSeeds(args: Pick<BowlPoolRow, 'playoff_seeds' | 'seeds_confirmed'> & { shown: unknown }): ConfirmSeedsPlan {
  const stored = asSeeds(args.playoff_seeds)
  if (!seedsComplete(stored)) return { ok: false, status: 400, error: SEEDS_INCOMPLETE_ERROR }
  const shown = args.shown
  const changed = { ok: false, status: 409, error: SEEDS_CHANGED_ERROR } as const
  if (!shown || typeof shown !== 'object' || Array.isArray(shown)) return changed
  const rec = shown as Record<string, unknown>
  if (Object.keys(rec).length !== 12) return changed
  for (let n = 1; n <= 12; n++) if (rec[String(n)] !== stored[n].id) return changed
  if (args.seeds_confirmed) return { ok: true, patch: null }
  return { ok: true, patch: { playoff_seeds: args.playoff_seeds, seeds_confirmed: true } }
}

export type OpenEntriesPlan =
  | { ok: false; status: 409; error: string; blockers: string[] }
  | { ok: true; patch: { entries_open: true } }

/** Open entries only when nothing blocks it. */
export function planOpenEntries(pool: BowlPoolRow, games: BowlGameRow[], now: Date): OpenEntriesPlan {
  const blockers = openEntriesBlockers(pool, games, now)
  if (blockers.length > 0) return { ok: false, status: 409, error: "Entries can't be opened yet.", blockers }
  return { ok: true, patch: { entries_open: true } }
}
