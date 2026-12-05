// Bowl Buster entry sheet: what the page shows, decided from the Sheet and the Draft.
// Pure, client-safe. The components only render what these return.

import { SLOTS, type Slot } from './bracket'
import { validateSubmission, type Draft, type Sheet, type SheetGame } from './entry-rules'
import { TBD_DATE_TIMEZONE, dayKey, fmtDayHeading, fmtKickoffTime } from './format'

// ---- The bowls, by day ----

export interface BowlDay { key: string; label: string; games: SheetGame[] }

const DATE_TBD_KEY = 'tbd'

/**
 * Bowls under Central-time day headings, days in calendar order and games in kickoff
 * order within a day. A game with a date but no time yet sits under its ESPN date
 * (see TBD_DATE_TIMEZONE); games with no kickoff at all go last under "Date TBD".
 */
export function bowlDays(bowls: SheetGame[]): BowlDay[] {
  const byKey = new Map<string, BowlDay>()
  const ordered = [...bowls].sort((a, b) => instant(a) - instant(b))
  for (const g of ordered) {
    const key = g.kickoff_at ? dayKey(g.kickoff_at, zoneOf(g)) : DATE_TBD_KEY
    let day = byKey.get(key)
    if (!day) {
      day = { key, label: g.kickoff_at ? fmtDayHeading(g.kickoff_at, zoneOf(g)) : 'Date TBD', games: [] }
      byKey.set(key, day)
    }
    day.games.push(g)
  }
  // "YYYY-MM-DD" keys sort as dates; the TBD bucket goes last.
  return [...byKey.values()].sort((a, b) =>
    a.key === DATE_TBD_KEY ? 1 : b.key === DATE_TBD_KEY ? -1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
  )
}

/** "7:00 PM" Central, or "time TBD" when ESPN hasn't set one. */
export function kickoffLabel(g: Pick<SheetGame, 'kickoff_at' | 'kickoff_tbd'>): string {
  return g.kickoff_at && !g.kickoff_tbd ? fmtKickoffTime(g.kickoff_at) : 'time TBD'
}

const instant = (g: SheetGame) => (g.kickoff_at ? Date.parse(g.kickoff_at) : Number.POSITIVE_INFINITY)
const zoneOf = (g: SheetGame) => (g.kickoff_tbd ? TBD_DATE_TIMEZONE : undefined)

// ---- Progress ----

/** The bracket in the order it is laid out, paired games next to each other. */
export const PLAYOFF_ORDER: Slot[] = ['R1A', 'R1D', 'R1B', 'R1C', 'QFA', 'QFD', 'QFB', 'QFC', 'SFA', 'SFB', 'F']

export type SheetField = 'name' | 'email' | 'entryName' | 'tiebreaker'

const FIELD_ORDER: SheetField[] = ['name', 'email', 'entryName', 'tiebreaker']
const FIELD_WORDS: Record<SheetField, string> = { name: 'name', email: 'email', entryName: 'entry name', tiebreaker: 'tiebreaker' }
const FIELD_OF_CODE: Record<string, SheetField> = { name: 'name', email: 'email', entry_name: 'entryName', tiebreaker: 'tiebreaker' }

export interface SheetProgress {
  picked: number
  total: number            // bowls + the 11 playoff games
  missing: SheetField[]    // fields that would not pass submission yet, in page order
  complete: boolean
  detail: string           // "<n> to go" | "still need: name, email" | "ready to submit"
}

const bowlPicked = (draft: Draft, g: SheetGame) => {
  const pick = draft.bowlPicks[g.id]
  return !!pick && (pick === g.home?.id || pick === g.away?.id)
}

/**
 * Which fields would not pass yet. Asks the same validator the server runs, so
 * "ready to submit" never promises more than the server accepts.
 */
function missingFields(draft: Draft, sheet: Sheet): SheetField[] {
  const check = validateSubmission(
    {
      name: draft.name, email: draft.email, entryName: draft.entryName, tiebreaker: draft.tiebreaker,
      bowlPicks: draft.bowlPicks, bracket: draft.bracket, version: sheet.version,
    },
    sheet,
  )
  if (check.ok) return []
  const failing = new Set(check.errors.map(e => FIELD_OF_CODE[e.code]).filter(Boolean))
  return FIELD_ORDER.filter(f => failing.has(f))
}

export function sheetProgress(draft: Draft, sheet: Sheet): SheetProgress {
  const total = sheet.bowls.length + SLOTS.length
  const picked = sheet.bowls.filter(g => bowlPicked(draft, g)).length + SLOTS.filter(s => !!draft.bracket[s]).length
  const missing = missingFields(draft, sheet)
  const left = total - picked
  const detail =
    left > 0 ? `${left} to go`
      : missing.length > 0 ? `still need: ${missing.map(f => FIELD_WORDS[f]).join(', ')}`
        : 'ready to submit'
  return { picked, total, missing, complete: left === 0 && missing.length === 0, detail }
}

// ---- "Next unpicked" ----

export type SheetTarget =
  | { kind: 'bowl'; gameId: string }
  | { kind: 'slot'; slot: Slot }
  | { kind: 'field'; field: SheetField }

/** The first bowl in display order without a pick, else the first open playoff game, else the first unfinished field. */
export function firstUnpicked(draft: Draft, sheet: Sheet): SheetTarget | null {
  for (const day of bowlDays(sheet.bowls)) {
    for (const g of day.games) if (!bowlPicked(draft, g)) return { kind: 'bowl', gameId: g.id }
  }
  const slot = PLAYOFF_ORDER.find(s => !draft.bracket[s])
  if (slot) return { kind: 'slot', slot }
  const field = missingFields(draft, sheet)[0]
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
