// Bowl Buster entry sheet: what the page shows, decided from the Sheet and the Draft.
// Pure, client-safe. The components only render what these return.

import {
  SLOTS, firstRoundLabel, placeholderSlotLabel, pruneBracket, roundOf, slotTeams, type Seeds, type Slot, type SlotPicks, type TeamSnap,
} from './bracket'
import { validateSubmission, type Draft, type Sheet, type SheetGame, type SubmissionError } from './entry-rules'
import { dayKey, fmtClockZone, fmtDayHeading, fmtShortDay } from '@/lib/display-time'
import { dayZone } from './format'

// ---- The bowls, by day ----

export interface BowlDay { key: string; label: string; games: SheetGame[] }

const DATE_TBD_KEY = 'tbd'

/**
 * Bowls under the day they kick off in `timeZone`, days in calendar order and games in kickoff
 * order within a day. A game with a date but no time yet sits under its ESPN date (`dayZone`); games with no kickoff at all go last under "Date TBD".
 */
export function bowlDays(bowls: SheetGame[], timeZone: string): BowlDay[] {
  const byKey = new Map<string, BowlDay>()
  const ordered = [...bowls].sort((a, b) => instant(a) - instant(b))
  for (const g of ordered) {
    const key = g.kickoff_at ? dayKey(g.kickoff_at, dayZone(g.kickoff_tbd, timeZone)) : DATE_TBD_KEY
    let day = byKey.get(key)
    if (!day) {
      day = { key, label: g.kickoff_at ? fmtDayHeading(g.kickoff_at, dayZone(g.kickoff_tbd, timeZone)) : 'Date TBD', games: [] }
      byKey.set(key, day)
    }
    day.games.push(g)
  }
  // "YYYY-MM-DD" keys sort as dates; the TBD bucket goes last.
  return [...byKey.values()].sort((a, b) =>
    a.key === DATE_TBD_KEY ? 1 : b.key === DATE_TBD_KEY ? -1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
  )
}

/** "7:00 PM CT", or "time TBD" when ESPN hasn't set one. */
export function kickoffLabel(g: Pick<SheetGame, 'kickoff_at' | 'kickoff_tbd'>, timeZone: string): string {
  return g.kickoff_at && !g.kickoff_tbd ? fmtClockZone(g.kickoff_at, timeZone) : 'time TBD'
}

const instant = (g: SheetGame) => (g.kickoff_at ? Date.parse(g.kickoff_at) : Number.POSITIVE_INFINITY)

/** Whether a bowl has a pick that is one of its two teams. */
export function bowlPicked(bowlPicks: Record<string, string>, g: SheetGame): boolean {
  const pick = bowlPicks[g.id]
  return !!pick && (pick === g.home?.id || pick === g.away?.id)
}

// ---- The playoff bracket ----

/** Rounds in the order they are laid out, paired games next to each other. */
export const BRACKET_ROUNDS: ReadonlyArray<{ title: string; slots: Slot[] }> = [
  { title: 'Round 1', slots: ['R1A', 'R1D', 'R1B', 'R1C'] },
  { title: 'Quarterfinals', slots: ['QFA', 'QFD', 'QFB', 'QFC'] },
  { title: 'Semifinals', slots: ['SFA', 'SFB'] },
  { title: 'Championship', slots: ['F'] },
]

/** The bracket in the order it is laid out: R1A, R1D, R1B, R1C, QFA, QFD, QFB, QFC, SFA, SFB, F. */
export const PLAYOFF_ORDER: Slot[] = BRACKET_ROUNDS.flatMap(r => r.slots)

/** What an undetermined side waits on: the pick from the round before. */
const WAITING_ON = { r1: 'TBD', qf: 'Your Round 1 pick', sf: 'Your quarterfinal pick', final: 'Your semifinal pick' } as const

/**
 * "Rose Bowl · Thu, Jan 1" once ESPN has put a game in the slot (it then has a date).
 * Before that, the slot's place in the bracket (`placeholderSlotLabel`: "Quarterfinal · 1 seed's
 * game"), or "Championship" for the final.
 */
export function slotLabel(slot: Slot, game: Pick<SheetGame, 'name' | 'kickoff_at' | 'kickoff_tbd'> | undefined, timeZone: string): string {
  const day = game?.kickoff_at ? fmtShortDay(game.kickoff_at, dayZone(game.kickoff_tbd, timeZone)) : null
  // First Round games are told apart by their pairing (ESPN names them all alike).
  const pairing = firstRoundLabel(slot)
  if (pairing) return day ? `${pairing} · ${day}` : pairing
  if (game && day) return `${game.name} · ${day}`
  return placeholderSlotLabel(slot) ?? 'Championship'
}

export interface BracketSide {
  team: TeamSnap | null   // null = waits on an earlier pick
  seed: number | null
  placeholder: string     // shown when team is null
}
export interface BracketGameView {
  slot: Slot; label: string; sides: [BracketSide, BracketSide]; pick: string | null
  /** ESPN's line for this game (display only), or null: see `lineFor`. */
  line: string | null
}
export interface BracketRoundView { title: string; games: BracketGameView[] }

function seedTeams(seeds: Seeds) {
  const team = new Map<string, TeamSnap>()
  const seed = new Map<string, number>()
  for (let n = 1; n <= 12; n++) {
    const t = seeds[n]
    if (t?.id) { team.set(t.id, t); seed.set(t.id, n) }
  }
  return { team, seed }
}

/**
 * ESPN's line for a bracket game, shown only when the two teams on screen are the two teams
 * the line is for. A First Round game always qualifies once ESPN has it (its teams are the
 * seeds); a later game's sides come from this person's own picks, so its line would describe
 * a matchup they may not be looking at.
 */
function lineFor(game: SheetGame | undefined, ids: [string | null, string | null]): string | null {
  const line = game?.odds_details?.trim()
  if (!line || !game?.home || !game.away || !ids[0] || !ids[1]) return null
  const same = (ids[0] === game.away.id && ids[1] === game.home.id) || (ids[0] === game.home.id && ids[1] === game.away.id)
  return same ? line : null
}

/** The bracket as laid out: each round's games with their label, both sides (seeded), the pick and the line. */
export function bracketView(seeds: Seeds, playoff: SheetGame[], picks: SlotPicks, timeZone: string): BracketRoundView[] {
  const known = seedTeams(seeds)
  return BRACKET_ROUNDS.map(({ title, slots }) => ({
    title,
    games: slots.map(slot => {
      const ids = slotTeams(slot, seeds, picks)
      const placeholder = WAITING_ON[roundOf(slot)]
      const side = (id: string | null): BracketSide => ({
        team: id ? known.team.get(id) ?? null : null,
        seed: id ? known.seed.get(id) ?? null : null,
        placeholder,
      })
      const pick = picks[slot]
      const game = playoff.find(g => g.slot === slot)
      return {
        slot,
        label: slotLabel(slot, game, timeZone),
        sides: [side(ids[0]), side(ids[1])],
        pick: pick && ids.includes(pick) ? pick : null,
        line: lineFor(game, ids),
      }
    }),
  }))
}

/**
 * Pick `teamId` in `slot`, or clear the slot when it is already the pick. Then only the
 * later picks that relied on the old team are dropped.
 */
export function pickSlot(seeds: Seeds, picks: SlotPicks, slot: Slot, teamId: string): SlotPicks {
  const next: SlotPicks = { ...picks }
  if (next[slot] === teamId) delete next[slot]
  else next[slot] = teamId
  return pruneBracket(seeds, next)
}

/** The team picked to win it all, if any. */
export function championOf(seeds: Seeds, picks: SlotPicks): TeamSnap | null {
  return picks.F ? seedTeams(seeds).team.get(picks.F) ?? null : null
}

// ---- Progress ----

export type SheetField = 'name' | 'email' | 'entryName' | 'tiebreaker'

const FIELD_ORDER: SheetField[] = ['name', 'email', 'entryName', 'tiebreaker']
const FIELD_WORDS: Record<SheetField, string> = { name: 'name', email: 'email', entryName: 'entry name', tiebreaker: 'tiebreaker' }
const FIELD_OF_CODE: Record<string, SheetField> = { name: 'name', email: 'email', entry_name: 'entryName', tiebreaker: 'tiebreaker' }

export interface SheetProgress {
  picked: number
  total: number            // bowls + the 11 playoff games
  missing: SheetField[]    // fields that would not pass submission yet, in page order
  complete: boolean        // the server's validator accepts the draft as it stands
  detail: string           // "<n> to go" | "still need: name, email" | "ready to submit"
}

/** The same validator the server runs, so the page never promises more than the server accepts. */
const checkDraft = (draft: Draft, sheet: Sheet) =>
  validateSubmission(
    {
      name: draft.name, email: draft.email, entryName: draft.entryName, tiebreaker: draft.tiebreaker,
      bowlPicks: draft.bowlPicks, bracket: draft.bracket, version: sheet.version,
    },
    sheet,
  )

export type FieldErrors = Partial<Record<SheetField, string>>

/** The field of a submission error, if it belongs to one. */
export const fieldOfError = (e: { code: string }): SheetField | undefined => FIELD_OF_CODE[e.code]

const fieldMessages = (errors: SubmissionError[]): FieldErrors => {
  const out: FieldErrors = {}
  for (const e of errors) {
    const f = fieldOfError(e)
    if (f && !out[f]) out[f] = e.message
  }
  return out
}

/** Why each field would not pass yet, in the server's words. Empty when they all pass. */
export function fieldErrors(draft: Draft, sheet: Sheet): FieldErrors {
  const check = checkDraft(draft, sheet)
  return check.ok ? {} : fieldMessages(check.errors)
}

const missingOf = (errors: FieldErrors) => FIELD_ORDER.filter(f => errors[f] !== undefined)

export function sheetProgress(draft: Draft, sheet: Sheet): SheetProgress {
  const total = sheet.bowls.length + SLOTS.length
  const picked = sheet.bowls.filter(g => bowlPicked(draft.bowlPicks, g)).length + SLOTS.filter(s => !!draft.bracket[s]).length
  const check = checkDraft(draft, sheet)
  const missing = check.ok ? [] : missingOf(fieldMessages(check.errors))
  const left = total - picked
  const detail =
    left > 0 ? `${left} to go`
      : missing.length > 0 ? `still need: ${missing.map(f => FIELD_WORDS[f]).join(', ')}`
        : check.ok ? 'ready to submit'
          : 'check your picks' // every game counted, yet a pick doesn't hold (not reachable from a reconciled draft)
  return { picked, total, missing, complete: check.ok, detail }
}

// ---- "Next unpicked" ----

export type SheetTarget =
  | { kind: 'bowl'; gameId: string }
  | { kind: 'slot'; slot: Slot }
  | { kind: 'field'; field: SheetField }

/** The first bowl in display order without a pick, else the first open playoff game, else the first unfinished field. */
export function firstUnpicked(draft: Draft, sheet: Sheet, timeZone: string): SheetTarget | null {
  for (const day of bowlDays(sheet.bowls, timeZone)) {
    for (const g of day.games) if (!bowlPicked(draft.bowlPicks, g)) return { kind: 'bowl', gameId: g.id }
  }
  const slot = PLAYOFF_ORDER.find(s => !draft.bracket[s])
  if (slot) return { kind: 'slot', slot }
  const field = missingOf(fieldErrors(draft, sheet))[0]
  return field ? { kind: 'field', field } : null
}

/** The element id each target renders under, so the page can scroll to it. */
export function targetId(t: SheetTarget): string {
  switch (t.kind) {
    case 'bowl': return `bowl-${t.gameId}`
    case 'slot': return `slot-${t.slot}`
    case 'field': return `field-${t.field}`
  }
}
