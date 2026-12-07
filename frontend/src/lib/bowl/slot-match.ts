// Bowl Buster: matching a playoff row to ESPN's game by hand, and letting a match go (spec §12.4).
// Pure and client-safe (no server import): the settings route checks a match or an unmatch with
// these before it writes, and the schedule card lists the choices and decides where Unmatch shows.
// The sync stays the one place a row is matched by itself; the teams ESPN names overrule a hand match.

import { roundOf, slotForEvent, type Seeds, type Slot } from './bracket'
import type { MappedBowlGame } from './espn'
import { detachedSlotPatch, type BowlGameRow } from './sync'

/** One ESPN game the commissioner can match a row to. `teams`: abbreviations ESPN names, away first; [] when none. */
export interface SlotOption { espnEventId: string; name: string; kickoffAt: string; kickoffTbd: boolean; teams: string[] }

export const MATCH_ERRORS = {
  notFound: 'Game not found.',
  notPlayoff: 'Only a playoff game is matched by hand.',
  alreadyMatched: 'This game is already matched. Unmatch it first.',
  notListed: 'ESPN does not list that game for this round. Refresh and try again.',
  takenElsewhere: 'That ESPN game is already matched to another row.',
  wrongSide: 'ESPN names a team from another part of the bracket in that game.',
  backedByTeams: 'This game is matched by its teams. It cannot be unmatched.',
  espnDown: 'Could not reach ESPN. Try again.',
} as const

type Refusal = { ok: false; status: 400 | 404 | 409; error: string }
const refuse = (status: Refusal['status'], error: string): Refusal => ({ ok: false, status, error })

/** The row's bracket slot; null for a bowl row. */
const slotOf = (row: Pick<BowlGameRow, 'round' | 'bracket_slot'>): Slot | null =>
  row.round !== 'bowl' && row.bracket_slot ? (row.bracket_slot as Slot) : null

/**
 * Whether an ESPN playoff game can sit in `slot` as far as its teams say: it names no team, or the
 * teams it names all belong to that slot. A team that is not one of the twelve seeds, or teams from
 * two parts of the bracket, belong to no slot.
 */
function teamsFit(g: MappedBowlGame, slot: Slot, seeds: Partial<Seeds>): boolean {
  if (g.round === 'bowl') return false
  const teamIds = [g.home_team, g.away_team].flatMap(t => (t ? [t.id] : []))
  return teamIds.length === 0 || slotForEvent(g.round, teamIds, seeds) === slot
}

/** ESPN playoff games of the row's round that no row of the pool holds and whose named teams do not belong to another row; by kickoff, then name. [] for a bowl row or a matched row. */
export function slotOptions(row: BowlGameRow, games: BowlGameRow[], mapped: MappedBowlGame[], seeds: Partial<Seeds>): SlotOption[] {
  const slot = slotOf(row)
  if (!slot || row.espn_event_id !== null) return []
  const held = new Set(games.flatMap(r => (r.espn_event_id ? [r.espn_event_id] : [])))
  return mapped
    .filter(g => g.round === roundOf(slot) && !held.has(g.espn_event_id) && teamsFit(g, slot, seeds))
    .sort((a, b) => Date.parse(a.kickoff_at) - Date.parse(b.kickoff_at) || a.name.localeCompare(b.name))
    .map(g => ({
      espnEventId: g.espn_event_id,
      name: g.name,
      kickoffAt: g.kickoff_at,
      kickoffTbd: g.kickoff_tbd,
      teams: [g.away_team, g.home_team].flatMap(t => (t ? [t.abbr] : [])),
    }))
}

export type MatchPlan = { ok: true; espnEventId: string } | Refusal

/**
 * Check a hand match against ESPN's current list (`mapped`) and the pool's rows. Refuses, in order:
 * a row not in the pool (404), a bowl row (400), a row already matched, an ESPN game not listed for
 * the row's round, one another row holds, one whose named teams belong elsewhere (409 each).
 */
export function planMatch(args: {
  games: BowlGameRow[]; gameId: string; espnEventId: string; mapped: MappedBowlGame[]; seeds: Partial<Seeds>
}): MatchPlan {
  const { games, gameId, espnEventId, mapped, seeds } = args
  const row = games.find(g => g.id === gameId)
  if (!row) return refuse(404, MATCH_ERRORS.notFound)
  const slot = slotOf(row)
  if (!slot) return refuse(400, MATCH_ERRORS.notPlayoff)
  if (row.espn_event_id !== null) return refuse(409, MATCH_ERRORS.alreadyMatched)
  const g = mapped.find(m => m.espn_event_id === espnEventId)
  if (!g || g.round !== roundOf(slot)) return refuse(409, MATCH_ERRORS.notListed)
  if (games.some(r => r.espn_event_id === espnEventId)) return refuse(409, MATCH_ERRORS.takenElsewhere)
  if (!teamsFit(g, slot, seeds)) return refuse(409, MATCH_ERRORS.wrongSide)
  return { ok: true, espnEventId }
}

/** A playoff row other than the championship that holds an ESPN game and has no team named: a match no team backs. */
export function canUnmatch(row: Pick<BowlGameRow, 'round' | 'espn_event_id' | 'home_team' | 'away_team'>): boolean {
  return (row.round === 'r1' || row.round === 'qf' || row.round === 'sf') && row.espn_event_id !== null && !row.home_team && !row.away_team
}

export type UnmatchPlan = { ok: true; patch: ReturnType<typeof detachedSlotPatch> } | Refusal

/**
 * Let a row go of its ESPN game: the detached patch. Refused for a row not in the pool (404), a bowl
 * row (400), a row a named team backs and the championship, which the sync matches by its round alone
 * (409). A row already unmatched (someone let it go since the page loaded) is accepted: the patch is
 * what it already holds.
 */
export function planUnmatch(args: { games: BowlGameRow[]; gameId: string }): UnmatchPlan {
  const row = args.games.find(g => g.id === args.gameId)
  if (!row) return refuse(404, MATCH_ERRORS.notFound)
  const slot = slotOf(row)
  if (!slot) return refuse(400, MATCH_ERRORS.notPlayoff)
  if (slot === 'F' || row.home_team || row.away_team) return refuse(409, MATCH_ERRORS.backedByTeams)
  return { ok: true, patch: detachedSlotPatch(roundOf(slot)) }
}
