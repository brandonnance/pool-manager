// Bowl Buster entry sheet: sending an entry, and what the page shows for each reply.
// Pure, client-safe. The components only render what these return.

import { firstRoundLabel, roundOf, type Round, type Slot } from './bracket'
import { normalizeEntryName, type Draft, type Sheet, type SubmissionInput } from './entry-rules'
import {
  PLAYOFF_ORDER, bowlDays, championOf, fieldOfError, slotLabel,
  type FieldErrors, type SheetTarget,
} from './sheet-view'

export const SUBMIT_URL = '/api/bowl/submit'

/** Shown for a network failure or a server error. The entry may or may not have been saved. */
export const SUBMIT_FAILED_MESSAGE = "Couldn't submit. Check your connection and try again."

/** The submit route's reply (400, `error: 'blocked'`) when the honeypot is filled. Nothing was saved. */
export const BLOCKED_MESSAGE = "That didn't go through. Reload the page and try again."

/**
 * The request body `POST /api/bowl/submit` expects: the draft as it stands, the sheet's version
 * and slug, and the honeypot under `trap` (a key no autofill or password manager fills).
 */
export function submissionBody(
  draft: Draft,
  sheet: Pick<Sheet, 'slug' | 'version'>,
  trap: string,
): SubmissionInput & { slug: string } {
  return {
    slug: sheet.slug,
    version: sheet.version,
    name: draft.name,
    email: draft.email,
    entryName: draft.entryName,
    tiebreaker: draft.tiebreaker,
    bowlPicks: draft.bowlPicks,
    bracket: draft.bracket,
    trap,
  }
}

/**
 * The request body `POST /api/bowl/entry` expects to save a changed entry (`action: 'edit'`).
 * No name, email or honeypot: the server takes who it is for from the token.
 */
export function editBody(
  draft: Draft,
  sheet: Pick<Sheet, 'slug' | 'version'>,
  edit: { entryId: string; token: string },
): Record<string, unknown> {
  return {
    slug: sheet.slug,
    token: edit.token,
    entryId: edit.entryId,
    action: 'edit',
    entryName: draft.entryName,
    tiebreaker: draft.tiebreaker,
    bowlPicks: draft.bowlPicks,
    bracket: draft.bracket,
    version: sheet.version,
  }
}

// ---- Reading the reply ----

/** The server's field errors, each at the place on the page it belongs to. */
export interface PlacedErrors {
  fields: FieldErrors
  games: Record<string, string>            // bowl game id -> message
  slots: Partial<Record<Slot, string>>
  other: string[]                          // nowhere on this page to show it
}

export const NO_ERRORS: PlacedErrors = { fields: {}, games: {}, slots: {}, other: [] }

export type SubmitOutcome =
  | { kind: 'done'; entryName: string | null; emailed: boolean }
  | { kind: 'invalid'; errors: PlacedErrors }   // 400 with field errors
  | { kind: 'stale'; message: string }          // the sheet changed since it loaded
  | { kind: 'taken'; message: string }          // 409 entry_name_taken
  | { kind: 'refused'; message: string }        // any other refusal: 404, 409, 429, a bare 400 (the honeypot's included)
  | { kind: 'failed' }                          // no reply, or a 5xx: the entry may have been saved

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v : null)

/**
 * What a reply from the submit route means. `status` is null when no reply came at all.
 * The body is whatever JSON came back (null if it wasn't JSON).
 */
export function readSubmitResponse(status: number | null, body: unknown, sheet: Pick<Sheet, 'bowls'>): SubmitOutcome {
  if (status === null || status >= 500) return { kind: 'failed' }
  const b = isRecord(body) ? body : {}

  if (status >= 200 && status < 300) {
    return b.ok === true
      ? { kind: 'done', entryName: text(b.entryName), emailed: b.emailed === true }
      : { kind: 'failed' }
  }

  if (status === 400 && Array.isArray(b.errors)) {
    const errors = b.errors.filter(
      (e): e is { code: string; message: string } & Record<string, unknown> =>
        isRecord(e) && typeof e.code === 'string' && typeof e.message === 'string',
    )
    const stale = errors.find(e => e.code === 'stale_sheet')
    if (stale) return { kind: 'stale', message: stale.message }
    if (errors.length > 0) return { kind: 'invalid', errors: placeErrors(errors, sheet) }
  }

  if (status === 409 && b.code === 'entry_name_taken') {
    return { kind: 'taken', message: text(b.message) ?? 'That entry name is taken. Pick another.' }
  }
  return { kind: 'refused', message: text(b.message) ?? SUBMIT_FAILED_MESSAGE }
}

/** File each error under its field, bowl or bracket game; anything else goes to `other`. */
export function placeErrors(
  errors: Array<{ code: string; message: string } & Record<string, unknown>>,
  sheet: Pick<Sheet, 'bowls'>,
): PlacedErrors {
  const out: PlacedErrors = { fields: {}, games: {}, slots: {}, other: [] }
  const bowlIds = new Set(sheet.bowls.map(g => g.id))
  for (const e of errors) {
    const field = fieldOfError(e)
    const gameId = typeof e.gameId === 'string' && bowlIds.has(e.gameId) ? e.gameId : null
    const slot = PLAYOFF_ORDER.find(s => s === e.slot)
    if (field) out.fields[field] ??= e.message
    else if (gameId) out.games[gameId] ??= e.message
    else if (slot) out.slots[slot] ??= e.message
    else if (!out.other.includes(e.message)) out.other.push(e.message)
  }
  return out
}

/** The first placed error in page order: name, email, entry name, the bowls, the bracket, the tiebreaker. */
export function firstErrorTarget(errors: PlacedErrors, sheet: Pick<Sheet, 'bowls'>, timeZone: string): SheetTarget | null {
  for (const field of ['name', 'email', 'entryName'] as const) {
    if (errors.fields[field]) return { kind: 'field', field }
  }
  for (const day of bowlDays(sheet.bowls, timeZone)) {
    for (const g of day.games) if (errors.games[g.id]) return { kind: 'bowl', gameId: g.id }
  }
  const slot = PLAYOFF_ORDER.find(s => errors.slots[s])
  if (slot) return { kind: 'slot', slot }
  return errors.fields.tiebreaker ? { kind: 'field', field: 'tiebreaker' } : null
}

// ---- A try whose reply never came ----
//
// Before each request the page stores the entry name it is sending (a "pending" marker, on
// this device, so it outlives a reload or a dropped tab). A definite reply clears it; no reply,
// a timeout or a 5xx leaves it. A later "taken" for that same name may be that first try.

/** Give up on a reply after this long: the request counts as failed and Submit comes back. */
export const SUBMIT_TIMEOUT_MS = 30_000

/** An entry name as the database compares it: the server's own normalization, in any case. */
export const normalEntryName = (name: string) => normalizeEntryName(name).toLowerCase()

/** Every reply but a failure is a definite answer about the entry, so it settles the pending marker. */
export const settlesPending = (outcome: SubmitOutcome) => outcome.kind !== 'failed'

/**
 * The entry-name error for a "taken" reply. `pendingBefore` is the marker that was stored
 * before this try: when it is this same name, an earlier try may be the entry that took it.
 */
export function takenMessage(serverMessage: string, pendingBefore: string | null, entryName: string): string {
  return pendingBefore !== null && pendingBefore === normalEntryName(entryName)
    ? 'That entry name is taken. Your first try may have gone through: check your email for the confirmation before you submit again under a new name.'
    : serverMessage
}

// ---- After the entry is in ----

export interface DonePick { game: string; team: string }
export interface LabelledPick extends DonePick { round: Round }

/**
 * Every pick as a pick list shows it: each bowl in display order (bowl name → team), then the
 * bracket in display order (game label → team), and the champion. The one place a pick list
 * (the done screen, the my-entries page) decides how a game is labelled.
 */
export function labelPicks(
  sheet: Pick<Sheet, 'bowls' | 'playoff' | 'seeds'>,
  draft: Pick<Draft, 'bowlPicks' | 'bracket'>,
  timeZone: string,
): { picks: LabelledPick[]; champion: string } {
  const picks: LabelledPick[] = []
  for (const day of bowlDays(sheet.bowls, timeZone)) {
    for (const g of day.games) {
      const id = draft.bowlPicks[g.id]
      const team = [g.away, g.home].find(t => t && t.id === id)
      if (team) picks.push({ game: g.name, team: team.name, round: 'bowl' })
    }
  }
  const seedTeam = new Map(Object.values(sheet.seeds).map(t => [t.id, t.name]))
  for (const slot of PLAYOFF_ORDER) {
    const id = draft.bracket[slot]
    const team = id ? seedTeam.get(id) : undefined
    if (team) picks.push({ game: firstRoundLabel(slot) ?? slotLabel(slot, sheet.playoff.find(g => g.slot === slot), timeZone), team, round: roundOf(slot) })
  }
  return { picks, champion: championOf(sheet.seeds, draft.bracket)?.name ?? '' }
}

/** The done screen's recap of the draft just sent: `labelPicks` without the rounds. */
export function donePicks(
  sheet: Pick<Sheet, 'bowls' | 'playoff' | 'seeds'>,
  draft: Pick<Draft, 'bowlPicks' | 'bracket'>,
  timeZone: string,
): { picks: DonePick[]; champion: string } {
  const { picks, champion } = labelPicks(sheet, draft, timeZone)
  return { picks: picks.map(({ game, team }) => ({ game, team })), champion }
}

/** What stays on this device once an entry is in: who it was for, and nothing else. */
export const nextEntryDraft = (d: Pick<Draft, 'name' | 'email'>): Draft => ({
  name: d.name, email: d.email, entryName: '', tiebreaker: '', bowlPicks: {}, bracket: {},
})
