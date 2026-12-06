/**
 * Saving through the private link: one re-pick for a game the entry still owes, or (when the pool
 * allows it) a whole edited entry, both before the lock. Server-only. The token is the credential
 * and is never logged or returned.
 */
import { getEntrantByToken, errorMessage, isEntrantToken, type Admin } from './server'
import { ENTRY_STALE_SHEET_MESSAGE, validateRepick, validateSubmission, type SubmissionError, type SubmissionInput } from './entry-rules'

export type SaveErrorCode = 'not_found' | 'locked' | 'edits_off' | 'not_needed' | 'entry_name_taken'

export type SaveResult =
  | { ok: true; entryId: string }
  | { ok: false; status: 400; errors: SubmissionError[] }
  | { ok: false; status: 404 | 409; code: SaveErrorCode; message: string }

type Refusal = Extract<SaveResult, { code: SaveErrorCode }>

/** The refusal for a code, with the player-facing message. */
export function saveRefusal(code: SaveErrorCode): Refusal {
  switch (code) {
    case 'not_found': return { ok: false, status: 404, code, message: 'Entry not found.' }
    case 'locked': return { ok: false, status: 409, code, message: 'Picks are locked. The first game has kicked off.' }
    case 'edits_off': return { ok: false, status: 409, code, message: "Changing picks isn't turned on for this pool." }
    case 'not_needed': return { ok: false, status: 409, code, message: 'That game already has your pick.' }
    case 'entry_name_taken': return { ok: false, status: 409, code, message: 'That entry name is taken. Pick another.' }
  }
}

/** Raised function messages that map to a refusal; a disabled entrant reads as missing. */
const RAISED: Array<[string, () => SaveResult]> = [
  ['not_found', () => saveRefusal('not_found')],
  ['entrant_disabled', () => saveRefusal('not_found')],
  ['locked', () => saveRefusal('locked')],
  ['edits_off', () => saveRefusal('edits_off')],
  ['not_needed', () => saveRefusal('not_needed')],
  ['entry_name_taken', () => saveRefusal('entry_name_taken')],
  ['stale_sheet', () => ({ ok: false, status: 400, errors: [{ code: 'stale_sheet', message: ENTRY_STALE_SHEET_MESSAGE }] })],
]

/** The private link keeps nothing on the device, so a stale sheet gets its own message here. */
const forEntryRoute = (errors: SubmissionError[]): SubmissionError[] =>
  errors.map(e => (e.code === 'stale_sheet' ? { ...e, message: ENTRY_STALE_SHEET_MESSAGE } : e))

/** Map a raised bowl_save_entry_picks message to a result. Null for anything else: that is a real failure. */
export function mapSaveError(message: string): SaveResult | null {
  const hit = RAISED.find(([code]) => new RegExp(`(^|[^a-z_])${code}($|[^a-z_])`).test(message))
  return hit ? hit[1]() : null
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Validate and save one change to one of the token holder's own entries. The picks sent to the
 * database come from a validator's output, never from the request. Throws on unexpected database
 * errors (the route turns that into a 500).
 */
export async function saveEntry(admin: Admin, slug: string, token: string, body: unknown, now: Date = new Date()): Promise<SaveResult> {
  const notFound = saveRefusal('not_found')
  if (!isRecord(body) || typeof token !== 'string' || !isEntrantToken(token)) return notFound

  const view = await getEntrantByToken(admin, slug, token, now)
  if (!view) return notFound
  if (!view.beforeLock || !view.sheet) return saveRefusal('locked')

  const entry = typeof body.entryId === 'string' ? view.entries.find(e => e.id === body.entryId) : undefined
  if (!entry) return notFound

  let args: { replace: boolean; entryName: string; tiebreaker: number; picks: Array<{ gameId: string; teamId: string }> }
  if (body.action === 'repick') {
    const checked = validateRepick(body, view.sheet, entry.saved.bowlPicks)
    if (!checked.ok) return { ok: false, status: 400, errors: forEntryRoute(checked.errors) }
    args = { replace: false, entryName: entry.entryName, tiebreaker: entry.tiebreaker, picks: checked.picks }
  } else if (body.action === 'edit') {
    if (!view.allowEdits) return saveRefusal('edits_off')
    // Who is saving comes from the token, never from the request.
    const input = {
      name: view.entrant.name, email: view.entrant.email,
      entryName: body.entryName, tiebreaker: body.tiebreaker, bowlPicks: body.bowlPicks, bracket: body.bracket, version: body.version,
    } as SubmissionInput
    const checked = validateSubmission(input, view.sheet)
    if (!checked.ok) return { ok: false, status: 400, errors: forEntryRoute(checked.errors) }
    args = { replace: true, entryName: checked.value.entryName, tiebreaker: checked.value.tiebreaker, picks: checked.value.picks }
  } else {
    return notFound
  }

  const { error } = await admin.rpc('bowl_save_entry_picks', {
    p_entry_id: entry.id,
    p_entrant_id: view.entrant.id,
    p_replace: args.replace,
    p_entry_name: args.entryName,
    p_tiebreaker: args.tiebreaker,
    p_picks: args.picks.map(p => ({ game_id: p.gameId, team_id: p.teamId })),
  })
  if (error) {
    const mapped = mapSaveError(errorMessage(error))
    if (mapped) return mapped
    throw new Error(errorMessage(error))
  }
  return { ok: true, entryId: entry.id }
}
