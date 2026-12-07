// Bowl Buster: is the pool accepting entries, and what stops the commissioner opening it.
// Pure: no I/O. Imported by server code, API routes and client components.

import {
  SLOTS, pruneBracket, roundOf, seedsComplete, validateBracket,
  type Round, type Seeds, type Slot, type SlotPicks, type TeamSnap,
} from './bracket'
import { asSeeds, asTeam, type BowlGameRow, type BowlPoolRow } from './sync'

export type EntryState = 'not_open' | 'open' | 'locked'

/** Locked once lock_at passes (checked first); open only when the commissioner opened it, the pool is open and a lock exists. */
export function entryState(
  pool: Pick<BowlPoolRow, 'entries_open' | 'lock_at'>,
  poolStatus: string,
  now: Date,
): EntryState {
  if (pool.lock_at && now.getTime() >= Date.parse(pool.lock_at)) return 'locked'
  if (pool.entries_open && poolStatus === 'open' && pool.lock_at) return 'open'
  return 'not_open'
}

/** True while picks can still be changed: the pool is open and its lock time is in the future. Entries being open plays no part. */
export function beforeLock(pool: Pick<BowlPoolRow, 'lock_at'>, poolStatus: string, now: Date): boolean {
  return poolStatus === 'open' && !!pool.lock_at && now.getTime() < Date.parse(pool.lock_at)
}

/** How each entry state reads: the one map behind the settings card and the pool page's header tag. */
export const ENTRY_STATE_LABEL: Record<EntryState, string> = {
  open: 'Accepting entries',
  not_open: 'Not open yet',
  locked: 'Locked',
}

/** Why the commissioner can't finish the pool yet. */
export const NOT_OVER_ERROR = 'The pool is not over yet. Every game must be final or voided.'

/**
 * The pool page's header tag for a Bowl Buster pool. Its generic status is 'open' from creation,
 * so the tag shows the entry state instead, in the settings card's words, with the look of the
 * generic status that means the same thing (not open yet looks like a draft).
 */
export function bowlStatusTag(
  pool: Pick<BowlPoolRow, 'entries_open' | 'lock_at'>,
  poolStatus: string,
  now: Date,
): { status: 'draft' | 'open' | 'locked' | 'completed'; label: string } {
  // A finished pool (the commissioner marked it done) reads Final, with the generic completed look.
  if (poolStatus === 'completed') return { status: 'completed', label: 'Final' }
  const state = entryState(pool, poolStatus, now)
  return { status: state === 'not_open' ? 'draft' : state, label: ENTRY_STATE_LABEL[state] }
}

/** Plain-language reasons entries can't be opened yet. Empty = OK to open. */
export function openEntriesBlockers(pool: BowlPoolRow, games: BowlGameRow[], now: Date): string[] {
  const blockers: string[] = []
  const bowls = games.filter(g => g.round === 'bowl' && g.included && !g.voided)

  if (bowls.length === 0) blockers.push('Sync the schedule from ESPN first.')
  const noTeams = bowls.filter(g => !g.home_team || !g.away_team)
  if (noTeams.length > 3) {
    blockers.push(`${noTeams.length} games don't have both teams yet. Wait for them or drop them.`)
  } else {
    for (const g of noTeams) blockers.push(`${g.name} doesn't have both teams yet. Wait for it or drop it.`)
  }

  if (!seedsComplete(asSeeds(pool.playoff_seeds))) {
    blockers.push("The playoff field isn't set yet (need all 12 seeds).")
  } else if (!pool.seeds_confirmed) {
    blockers.push('Confirm the 12 playoff seeds.')
  }

  if (!pool.lock_at) {
    if (bowls.length > 0) blockers.push('No included game has a kickoff time yet.')
  } else if (now.getTime() >= Date.parse(pool.lock_at)) {
    blockers.push('The first game has already kicked off.')
  }
  return blockers
}

// ---- The public entry sheet ----

export interface SheetGame {
  id: string; round: Round; slot: Slot | null; name: string
  kickoff_at: string | null; kickoff_tbd: boolean
  home: TeamSnap | null; away: TeamSnap | null; odds_details: string | null
}
export interface Sheet {
  poolName: string; slug: string; seasonYear: number; lockAt: string
  bowls: SheetGame[]
  playoff: SheetGame[]
  seeds: Seeds
  entryCount: number
  version: string
}

const toSheetGame = (r: BowlGameRow): SheetGame => ({
  id: r.id, round: r.round as Round, slot: (r.bracket_slot as Slot | null) ?? null, name: r.name,
  kickoff_at: r.kickoff_at, kickoff_tbd: r.kickoff_tbd,
  home: asTeam(r.home_team), away: asTeam(r.away_team), odds_details: r.odds_details,
})

const instant = (iso: string | null) => (iso ? Date.parse(iso) : Number.POSITIVE_INFINITY)

/** Throws unless the pool has 12 complete seeds and a lock time; callers check first (see getSheet). */
export function buildSheet(pool: BowlPoolRow, poolName: string, games: BowlGameRow[], entryCount: number): Sheet {
  const seeds = asSeeds(pool.playoff_seeds)
  if (!seedsComplete(seeds)) throw new Error('Cannot build a sheet: the playoff seeds are incomplete.')
  if (!pool.lock_at) throw new Error('Cannot build a sheet: the pool has no lock time.')

  const bowls = games
    .filter(g => g.round === 'bowl' && g.included && !g.voided)
    .sort((a, b) => instant(a.kickoff_at) - instant(b.kickoff_at) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map(toSheetGame)
  const playoff = SLOTS.map(slot => {
    const row = games.find(g => g.bracket_slot === slot)
    if (!row) throw new Error(`Cannot build a sheet: missing playoff slot ${slot}.`)
    return toSheetGame(row)
  })

  return {
    poolName, slug: pool.public_slug, seasonYear: pool.season_year, lockAt: pool.lock_at,
    bowls, playoff, seeds, entryCount, version: sheetVersion(bowls, seeds),
  }
}

/** Stable stamp of what a pick depends on: each included bowl's id and its two teams (as a pair: a home/away flip changes no pick), and the 12 seeds. */
export function sheetVersion(bowls: SheetGame[], seeds: Seeds): string {
  const games = [...bowls]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(g => `${g.id}:${[g.away?.id ?? '', g.home?.id ?? ''].sort().join(':')}`)
  const seedIds = Array.from({ length: 12 }, (_, i) => seeds[i + 1]?.id ?? '')
  const text = `${games.join('|')}#${seedIds.join(',')}`
  let h = 0x811c9dc5 // FNV-1a, 32 bit
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

// ---- Submission ----

export interface SubmissionInput {
  name: string; email: string; entryName: string; tiebreaker: number | string
  bowlPicks: Record<string, string>   // game id -> team id
  bracket: SlotPicks
  version: string
  trap?: string                       // honeypot; checked (and dropped) by the API route, not here
}
export interface NormalizedEntry {
  name: string; email: string; entryName: string; tiebreaker: number
  picks: Array<{ gameId: string; teamId: string }>
}
export type SubmissionError =
  | { code: 'name' | 'email' | 'entry_name' | 'tiebreaker' | 'stale_sheet'; message: string }
  | { code: 'missing_pick' | 'invalid_pick'; message: string; gameId: string }
  | { code: 'bracket'; message: string; slot: Slot }

/** The public sheet's stale message: its draft is kept on the device. */
export const STALE_SHEET_MESSAGE = 'The sheet changed since you opened it. Reload to see the latest games. Your picks are saved on this device.'
/** The private link's stale message (re-pick and edit): nothing there is kept on the device. */
export const ENTRY_STALE_SHEET_MESSAGE = 'The games changed since you opened this. Press Reload, then check your picks and save again.'

const ROUND_LABEL: Record<Round, string> = {
  bowl: 'Bowl games', r1: 'First round', qf: 'Quarterfinals', sf: 'Semifinals', final: 'Championship',
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/g
const HAS_CONTROL_RE = new RegExp(CONTROL_RE.source)
const LINE_BREAK_RE = /[\t\n\r]/g
const FORMAT_RE = /\p{Cf}/gu // zero-width and bidirectional marks, joiners, the byte order mark

/**
 * An entry name (and a person's name) as it is stored and compared: tabs and line breaks become
 * spaces, other control characters and invisible format characters (Unicode Cf, including the
 * zero-width joiner, so compound emoji lose their joins) are removed, then whitespace is collapsed
 * and trimmed. The one normalizer: the server stores this, and the page compares names with it.
 */
export const normalizeEntryName = (raw: string): string =>
  raw.replace(LINE_BREAK_RE, ' ').replace(CONTROL_RE, '').replace(FORMAT_RE, '').replace(/\s+/g, ' ').trim()

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** The trimmed, lower-cased address, or null when it is not a string, is too long, has a control character, or is not shaped like an address. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  // Length and control characters are checked before the regex so it never sees a huge string.
  if (raw.length > 254 || HAS_CONTROL_RE.test(raw) || !EMAIL_RE.test(email)) return null
  return email
}

function parseTiebreaker(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.length <= 10 && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN
  return Number.isInteger(n) && n >= 0 && n <= 200 ? n : null
}

export function validateSubmission(
  input: SubmissionInput,
  sheet: Sheet,
): { ok: true; value: NormalizedEntry } | { ok: false; errors: SubmissionError[] } {
  // Untrusted JSON: anything that is not a plain object has no matching version.
  const o: Partial<SubmissionInput> = isRecord(input) ? (input as Partial<SubmissionInput>) : {}
  if (o.version !== sheet.version) {
    return {
      ok: false,
      errors: [{
        code: 'stale_sheet',
        message: STALE_SHEET_MESSAGE,
      }],
    }
  }

  const errors: SubmissionError[] = []
  const rawName = str(o.name)
  const name = rawName.length > 200 ? '' : normalizeEntryName(rawName)
  if (name.length < 1 || name.length > 60) errors.push({ code: 'name', message: 'Enter your name.' })

  const email = normalizeEmail(o.email)
  if (email === null) errors.push({ code: 'email', message: "That doesn't look like an email address." })

  const rawEntryName = str(o.entryName)
  const entryName = rawEntryName.length > 200 ? '' : normalizeEntryName(rawEntryName)
  if (entryName.length < 2 || entryName.length > 40) {
    errors.push({ code: 'entry_name', message: 'Entry name needs 2 to 40 characters.' })
  }

  const tiebreaker = parseTiebreaker(o.tiebreaker)
  if (tiebreaker === null) errors.push({ code: 'tiebreaker', message: 'Tiebreaker must be a whole number from 0 to 200.' })

  const picks: NormalizedEntry['picks'] = []
  const bowlPicks: Record<string, unknown> = isRecord(o.bowlPicks) ? o.bowlPicks : {}
  const onSheet = new Set<string>()
  for (const g of sheet.bowls) {
    onSheet.add(g.id)
    const pick = bowlPicks[g.id]
    if (pick === undefined || pick === '') {
      errors.push({ code: 'missing_pick', gameId: g.id, message: `Pick a winner for ${g.name}.` })
    } else if (typeof pick !== 'string' || (pick !== g.home?.id && pick !== g.away?.id)) {
      errors.push({ code: 'invalid_pick', gameId: g.id, message: `That pick isn't one of the two teams in ${g.name}.` })
    } else {
      picks.push({ gameId: g.id, teamId: pick })
    }
  }
  for (const id of Object.keys(bowlPicks)) {
    if (!onSheet.has(id)) {
      errors.push({ code: 'invalid_pick', gameId: id, message: "That game isn't on the sheet." })
    }
  }

  const bracket: SlotPicks = isRecord(o.bracket) ? (o.bracket as SlotPicks) : {}
  const check = validateBracket(sheet.seeds, bracket)
  if (!check.ok) {
    errors.push({
      code: 'bracket', slot: check.slot,
      message: check.reason === 'missing'
        ? `Finish your bracket: ${ROUND_LABEL[roundOf(check.slot)]} is missing a pick.`
        : `Check your bracket: that ${ROUND_LABEL[roundOf(check.slot)]} pick isn't one of the two teams that can play there.`,
    })
  }

  if (errors.length > 0 || tiebreaker === null || email === null) return { ok: false, errors }

  for (const g of sheet.playoff) picks.push({ gameId: g.id, teamId: bracket[g.slot as Slot] as string })
  return { ok: true, value: { name, email, entryName, tiebreaker, picks } }
}

// ---- Changing picks before the lock ----

/** The sheet's bowls, in sheet order, that have both teams and where `bowlPicks` holds no pick on either team. The one rule for whether a bowl pick counts. */
export function missingPicks(sheet: Pick<Sheet, 'bowls'>, bowlPicks: Record<string, string>): SheetGame[] {
  return sheet.bowls.filter(g => {
    if (!g.home || !g.away) return false
    const pick = bowlPicks[g.id]
    return pick !== g.home.id && pick !== g.away.id
  })
}

const NOTHING_TO_SAVE: SubmissionError = { code: 'invalid_pick', gameId: '', message: 'Nothing to save.' }

/**
 * Picks for games the entry still owes. `input` is the request body: only `picks` (game id -> team id)
 * and `version` are read; every other key is ignored. `saved` is the entry's current bowl picks.
 */
export function validateRepick(
  input: unknown,
  sheet: Sheet,
  saved: Record<string, string>,
): { ok: true; picks: Array<{ gameId: string; teamId: string }> } | { ok: false; errors: SubmissionError[] } {
  const o: Record<string, unknown> = isRecord(input) ? input : {}
  if (o.version !== sheet.version) return { ok: false, errors: [{ code: 'stale_sheet', message: ENTRY_STALE_SHEET_MESSAGE }] }

  const requested = isRecord(o.picks) ? Object.entries(o.picks) : []
  if (requested.length === 0) return { ok: false, errors: [NOTHING_TO_SAVE] }

  const owed = new Map(missingPicks(sheet, saved).map(g => [g.id, g]))
  const errors: SubmissionError[] = []
  const picks: Array<{ gameId: string; teamId: string }> = []
  for (const [gameId, teamId] of requested) {
    const game = owed.get(gameId)
    if (!game) {
      const onSheet = sheet.bowls.some(g => g.id === gameId)
      errors.push({ code: 'invalid_pick', gameId, message: onSheet ? 'That game already has your pick.' : "That game isn't on the sheet." })
    } else if (typeof teamId !== 'string' || (teamId !== game.home?.id && teamId !== game.away?.id)) {
      errors.push({ code: 'invalid_pick', gameId, message: `That pick isn't one of the two teams in ${game.name}.` })
    } else {
      picks.push({ gameId, teamId })
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, picks }
}

// ---- Browser-saved draft ----

export interface Draft {
  name: string; email: string; entryName: string; tiebreaker: string
  bowlPicks: Record<string, string>; bracket: SlotPicks
}


/** Keep what still applies to this sheet; drop picks for games or teams that are gone, then prune the bracket. */
export function reconcileDraft(draft: Partial<Draft> | null, sheet: Sheet): Draft {
  const d: Record<string, unknown> = isRecord(draft) ? draft : {}

  const bowlPicks: Record<string, string> = {}
  if (isRecord(d.bowlPicks)) {
    for (const g of sheet.bowls) {
      const pick = d.bowlPicks[g.id]
      if (typeof pick === 'string' && (pick === g.home?.id || pick === g.away?.id)) bowlPicks[g.id] = pick
    }
  }

  const raw: SlotPicks = {}
  if (isRecord(d.bracket)) {
    for (const slot of SLOTS) {
      const pick = d.bracket[slot]
      if (typeof pick === 'string') raw[slot] = pick
    }
  }

  return {
    name: str(d.name), email: str(d.email), entryName: str(d.entryName), tiebreaker: str(d.tiebreaker),
    bowlPicks, bracket: pruneBracket(sheet.seeds, raw),
  }
}
