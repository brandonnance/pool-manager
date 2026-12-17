import { describe, it, expect } from 'vitest'
import { buildSheet, reconcileDraft, type Draft } from '../entry-rules'
import type { SlotPicks } from '../bracket'
import { bowlDays } from '../sheet-view'
import {
  BLOCKED_MESSAGE, NO_ERRORS, SUBMIT_FAILED_MESSAGE, donePicks, editBody, firstErrorTarget, labelPicks, nextEntryDraft, normalEntryName, placeErrors,
  readSubmitResponse, settlesPending, submissionBody, takenMessage, type SubmitOutcome,
} from '../submit-view'
import { pool25, rows2025, rowsPlaceholders } from './helpers'

// The viewer's zone in these tests
const CT = 'America/Chicago'


const sheet = buildSheet(pool25, 'P', rows2025, 0)
const s = sheet.seeds
const fullBracket: SlotPicks = {
  R1A: s[8].id, R1B: s[7].id, R1C: s[6].id, R1D: s[5].id,
  QFA: s[1].id, QFB: s[2].id, QFC: s[3].id, QFD: s[4].id,
  SFA: s[1].id, SFB: s[2].id, F: s[1].id,
}
const order = bowlDays(sheet.bowls, CT).flatMap(d => d.games)
const full: Draft = {
  ...reconcileDraft(null, sheet),
  name: 'Pat', email: 'pat@example.com', entryName: 'Pat Picks', tiebreaker: '52',
  bowlPicks: Object.fromEntries(sheet.bowls.map(g => [g.id, g.away!.id])),
  bracket: fullBracket,
}

describe('editBody', () => {
  it('is the nine keys the entry route reads, and never name, email or the honeypot', () => {
    const body = editBody(full, sheet, { entryId: 'ey-1', token: 'tok-secret' })
    expect(body).toEqual({
      slug: sheet.slug, token: 'tok-secret', entryId: 'ey-1', action: 'edit',
      entryName: 'Pat Picks', tiebreaker: '52', bowlPicks: full.bowlPicks, bracket: fullBracket, version: sheet.version,
    })
    expect(Object.keys(body)).toHaveLength(9)
    for (const k of ['name', 'email', 'trap']) expect(body).not.toHaveProperty(k)
  })
})

describe('submissionBody', () => {
  it('is the draft plus the sheet version, the slug and the honeypot', () => {
    expect(submissionBody(full, sheet, '')).toEqual({
      slug: sheet.slug, version: sheet.version,
      name: 'Pat', email: 'pat@example.com', entryName: 'Pat Picks', tiebreaker: '52',
      bowlPicks: full.bowlPicks, bracket: fullBracket, trap: '',
    })
  })

  it('sends the honeypot under a key no autofill matches', () => {
    const keys = Object.keys(submissionBody(full, sheet, 'x'))
    expect(keys).not.toContain('website')
    expect(submissionBody(full, sheet, 'x')).toMatchObject({ trap: 'x' })
  })
})

describe('readSubmitResponse', () => {
  const read = (status: number | null, body: unknown) => readSubmitResponse(status, body, sheet)

  it('reads a saved entry, with or without the email going out', () => {
    expect(read(200, { ok: true, entryName: 'Pat Picks', emailed: true })).toEqual({ kind: 'done', entryName: 'Pat Picks', emailed: true })
    expect(read(200, { ok: true, entryName: 'Pat Picks', emailed: false })).toEqual({ kind: 'done', entryName: 'Pat Picks', emailed: false })
  })

  it('reads a honeypot refusal as a refusal with its message, never as a saved entry', () => {
    const blocked = read(400, { error: 'blocked', message: BLOCKED_MESSAGE })
    expect(blocked).toEqual({ kind: 'refused', message: "That didn't go through. Reload the page and try again." })
    expect(settlesPending(blocked)).toBe(true)
  })

  it('treats no reply, a server error, or a 200 that is not a success as a failure', () => {
    expect(read(null, null)).toEqual({ kind: 'failed' })
    expect(read(500, { message: 'Something went wrong. Try again.' })).toEqual({ kind: 'failed' })
    expect(read(502, null)).toEqual({ kind: 'failed' })
    expect(read(200, null)).toEqual({ kind: 'failed' })
  })

  it('reads a stale sheet out of a 400', () => {
    const message = 'The sheet changed since you opened it. Reload to see the latest games. Your picks are saved on this device.'
    expect(read(400, { errors: [{ code: 'stale_sheet', message }] })).toEqual({ kind: 'stale', message })
  })

  it('places a 400\'s errors at their fields and games', () => {
    const out = read(400, {
      errors: [
        { code: 'entry_name', message: 'Entry name needs 2 to 40 characters.' },
        { code: 'missing_pick', gameId: order[0].id, message: 'Pick a winner for X.' },
        { code: 'bracket', slot: 'QFB', message: 'Finish your bracket: Quarterfinals is missing a pick.' },
        { nonsense: true },
      ],
    })
    expect(out).toEqual({
      kind: 'invalid',
      errors: {
        fields: { entryName: 'Entry name needs 2 to 40 characters.' },
        games: { [order[0].id]: 'Pick a winner for X.' },
        slots: { QFB: 'Finish your bracket: Quarterfinals is missing a pick.' },
        other: [],
      },
    })
  })

  it('reads entry_name_taken apart from the other refusals', () => {
    expect(read(409, { code: 'entry_name_taken', message: 'That entry name is taken. Pick another.' }))
      .toEqual({ kind: 'taken', message: 'That entry name is taken. Pick another.' })
    expect(read(409, { code: 'locked', message: 'Entries are closed. The first game has kicked off.' }))
      .toEqual({ kind: 'refused', message: 'Entries are closed. The first game has kicked off.' })
    expect(read(404, { code: 'not_found', message: 'Pool not found.' })).toEqual({ kind: 'refused', message: 'Pool not found.' })
    expect(read(429, { message: 'Too many tries. Wait a bit and try again.' }))
      .toEqual({ kind: 'refused', message: 'Too many tries. Wait a bit and try again.' })
    expect(read(400, { message: 'Invalid request.' })).toEqual({ kind: 'refused', message: 'Invalid request.' })
    expect(read(403, null)).toEqual({ kind: 'refused', message: SUBMIT_FAILED_MESSAGE })
  })
})

describe('placeErrors and firstErrorTarget', () => {
  it('sends an error with no place on the page to `other`', () => {
    const out = placeErrors([{ code: 'invalid_pick', gameId: 'gone', message: "That game isn't on the sheet." }], sheet)
    expect(out).toEqual({ ...NO_ERRORS, other: ["That game isn't on the sheet."] })
  })

  it('finds the first error in page order', () => {
    const errors = placeErrors([
      { code: 'tiebreaker', message: 't' },
      { code: 'bracket', slot: 'R1C', message: 'b' },
      { code: 'missing_pick', gameId: order[3].id, message: 'm3' },
      { code: 'missing_pick', gameId: order[1].id, message: 'm1' },
    ], sheet)
    expect(firstErrorTarget(errors, sheet, CT)).toEqual({ kind: 'bowl', gameId: order[1].id })
    expect(firstErrorTarget({ ...errors, games: {} }, sheet, CT)).toEqual({ kind: 'slot', slot: 'R1C' })
    expect(firstErrorTarget({ ...errors, games: {}, slots: {} }, sheet, CT)).toEqual({ kind: 'field', field: 'tiebreaker' })
    expect(firstErrorTarget({ ...errors, fields: { email: 'e', tiebreaker: 't' } }, sheet, CT)).toEqual({ kind: 'field', field: 'email' })
    expect(firstErrorTarget(NO_ERRORS, sheet, CT)).toBeNull()
  })
})

describe('a try whose reply never came', () => {
  const plain = 'That entry name is taken. Pick another.'

  it('normalizes entry names the way the database compares them', () => {
    expect(normalEntryName('  Pat   Picks ')).toBe('pat picks')
    expect(normalEntryName('Pat Picks')).not.toBe(normalEntryName('Pat Picks 2'))
  })

  it('says the first try may have gone through only when the pending marker is this same name', () => {
    expect(takenMessage(plain, null, 'Pat Picks')).toBe(plain)
    expect(takenMessage(plain, 'someone else', 'Pat Picks')).toBe(plain)
    expect(takenMessage(plain, 'pat picks', ' PAT  Picks')).toMatch(
      /may have gone through: check your email for the confirmation before you submit again under a new name/,
    )
  })

  it('every reply but a failure settles the pending marker', () => {
    const settled: SubmitOutcome[] = [
      { kind: 'done', entryName: 'x', emailed: true },
      { kind: 'invalid', errors: NO_ERRORS },
      { kind: 'stale', message: 'm' },
      { kind: 'taken', message: 'm' },
      { kind: 'refused', message: 'm' },
    ]
    expect(settled.map(settlesPending)).toEqual([true, true, true, true, true])
    expect(settlesPending({ kind: 'failed' })).toBe(false)
  })
})

describe('normalEntryName', () => {
  it('compares names the way the server stores them: hidden characters and tabs do not make a different name', () => {
    expect(normalEntryName('Hail\tMary')).toBe('hail mary')
    expect(normalEntryName('Pat\u200b PICKS')).toBe(normalEntryName('pat picks'))
  })
})

describe('the done screen', () => {
  it('lists every bowl in display order, then the bracket, from the draft just sent', () => {
    const { picks, champion } = donePicks(sheet, full, CT)
    expect(picks).toHaveLength(sheet.bowls.length + 11)
    expect(picks[0]).toEqual({ game: order[0].name, team: order[0].away!.name })
    expect(picks.slice(sheet.bowls.length, sheet.bowls.length + 2)).toEqual([
      { game: 'First Round · 8 vs 9', team: 'Oklahoma' },
      { game: 'First Round · 5 vs 12', team: 'Oregon' },
    ])
    expect(picks.at(-1)).toEqual({ game: 'National Championship · Mon, Jan 19', team: 'Indiana' })
    expect(champion).toBe('Indiana')
  })

  it('no two rows of a full bracket share a label, and each First Round row names its seeds', () => {
    const labels = donePicks(sheet, full, CT).picks.map(p => p.game)
    expect(new Set(labels).size).toBe(labels.length)
    expect(labels.filter(l => l.startsWith('First Round'))).toEqual([
      'First Round · 8 vs 9', 'First Round · 5 vs 12', 'First Round · 7 vs 10', 'First Round · 6 vs 11',
    ])
  })

  it('before ESPN fills a playoff slot, each row is named by its place in the bracket: eleven distinct labels', () => {
    const placeholders = buildSheet(pool25, 'P', rowsPlaceholders, 0)
    const labels = labelPicks(placeholders, full, CT).picks.slice(placeholders.bowls.length).map(p => p.game)
    expect(labels).toEqual([
      'First Round · 8 vs 9', 'First Round · 5 vs 12', 'First Round · 7 vs 10', 'First Round · 6 vs 11',
      "Quarterfinal · 1 seed's game", "Quarterfinal · 4 seed's game", "Quarterfinal · 2 seed's game", "Quarterfinal · 3 seed's game",
      "Semifinal · 1 and 4 seeds' side", "Semifinal · 2 and 3 seeds' side",
      'Championship',
    ])
    expect(new Set(labels).size).toBe(11)
    // The done screen's recap (and the my-entries page) read the same labels.
    expect(donePicks(placeholders, full, CT).picks.slice(placeholders.bowls.length).map(p => p.game)).toEqual(labels)
  })

  it('labelPicks is the same list with each row\'s round', () => {
    const labelled = labelPicks(sheet, full, CT)
    expect(labelled.picks.map(({ game, team }) => ({ game, team }))).toEqual(donePicks(sheet, full, CT).picks)
    expect(labelled.champion).toBe('Indiana')
    const rounds = labelled.picks.map(p => p.round)
    expect(rounds.slice(0, sheet.bowls.length).every(r => r === 'bowl')).toBe(true)
    expect(rounds.slice(sheet.bowls.length)).toEqual(['r1', 'r1', 'r1', 'r1', 'qf', 'qf', 'qf', 'qf', 'sf', 'sf', 'final'])
  })

  it('keeps only who the entry was for', () => {
    expect(nextEntryDraft(full)).toEqual({
      name: 'Pat', email: 'pat@example.com', entryName: '', tiebreaker: '', bowlPicks: {}, bracket: {},
    })
  })
})
