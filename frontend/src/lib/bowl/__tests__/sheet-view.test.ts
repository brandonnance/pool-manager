import { describe, it, expect } from 'vitest'
import { buildSheet, reconcileDraft, type Draft, type SheetGame } from '../entry-rules'
import type { SlotPicks } from '../bracket'
import {
  BRACKET_ROUNDS, PLAYOFF_ORDER, bowlDays, bowlPicked, bracketView, championOf, fieldErrors, firstUnpicked,
  kickoffLabel, pickSlot, sheetProgress, slotLabel, targetId,
} from '../sheet-view'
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
const allBowls = Object.fromEntries(sheet.bowls.map(g => [g.id, g.away!.id]))
const empty = reconcileDraft(null, sheet)
const fields = { name: 'Pat', email: 'pat@example.com', entryName: 'Pat Picks', tiebreaker: '52' }
const draft = (over: Partial<Draft>): Draft => ({ ...empty, ...over })

function game(id: string, kickoff_at: string | null, kickoff_tbd = false): SheetGame {
  return { id, round: 'bowl', slot: null, name: id, kickoff_at, kickoff_tbd, home: null, away: null, odds_details: null }
}

describe('bowlDays', () => {
  it("groups by the viewer's calendar day, in kickoff order, with no-date games last", () => {
    const days = bowlDays([
      game('no-date', null),
      game('sun', '2026-12-13T18:00:00Z'),
      game('sat-night', '2026-12-13T03:00:00Z'), // 9 PM Saturday in Central
      game('sat-noon', '2026-12-12T18:00:00Z'),
      game('new-years-tbd', '2027-01-01T05:00:00Z', true), // ESPN's midnight-Eastern placeholder
    ], CT)
    expect(days.map(d => [d.label, d.games.map(g => g.id)])).toEqual([
      ['Saturday, Dec 12', ['sat-noon', 'sat-night']],
      ['Sunday, Dec 13', ['sun']],
      ['Friday, Jan 1', ['new-years-tbd']],
      ['Date TBD', ['no-date']],
    ])
  })

  it('keeps every bowl of a real sheet, first day first', () => {
    const days = bowlDays(sheet.bowls, CT)
    expect(days.flatMap(d => d.games)).toHaveLength(sheet.bowls.length)
    expect(days[0].label).toBe('Saturday, Dec 13') // 2025-12-14T01:00Z is 7 PM Saturday in Central
    expect(days[0].games[0].home?.name).toBe('Washington')
    expect(new Set(days.map(d => d.key)).size).toBe(days.length)
  })

  it("labels a kickoff with the viewer's time, or time TBD", () => {
    expect(kickoffLabel({ kickoff_at: '2026-12-13T03:00:00Z', kickoff_tbd: false }, CT)).toBe('9:00 PM CT')
    expect(kickoffLabel({ kickoff_at: '2027-01-01T05:00:00Z', kickoff_tbd: true }, CT)).toBe('time TBD')
    expect(kickoffLabel({ kickoff_at: null, kickoff_tbd: false }, CT)).toBe('time TBD')
  })

  it('the same game sits under each viewer\'s own day, a time-TBD one under ESPN\'s date everywhere', () => {
    const games = [game('late', '2026-12-13T03:00:00Z'), game('tbd', '2026-12-13T05:00:00Z', true)]
    const days = (zone: string) => bowlDays(games, zone).map(d => `${d.label}: ${d.games.map(g => g.id)}`)
    expect(days('America/Los_Angeles')).toEqual(['Saturday, Dec 12: late', 'Sunday, Dec 13: tbd'])
    expect(days('Europe/London')).toEqual(['Sunday, Dec 13: late,tbd'])
    expect(kickoffLabel(games[0], 'America/Los_Angeles')).toBe('7:00 PM PT')
  })
})

describe('sheetProgress', () => {
  it('counts bowls plus the 11 playoff games', () => {
    expect(sheetProgress(empty, sheet)).toEqual({
      picked: 0, total: sheet.bowls.length + 11,
      missing: ['name', 'email', 'entryName', 'tiebreaker'], complete: false,
      detail: `${sheet.bowls.length + 11} to go`,
    })
    const some = draft({ bowlPicks: { [sheet.bowls[0].id]: sheet.bowls[0].home!.id }, bracket: { R1A: s[8].id } })
    expect(sheetProgress(some, sheet)).toMatchObject({ picked: 2, detail: `${sheet.bowls.length + 9} to go` })
  })

  it('does not count a pick that is not one of the two teams', () => {
    const bad = draft({ bowlPicks: { [sheet.bowls[0].id]: 'nope', ghost: 'x' } })
    expect(sheetProgress(bad, sheet).picked).toBe(0)
  })

  it('names the fields still needed once every game is picked', () => {
    const picks = { bowlPicks: allBowls, bracket: fullBracket }
    expect(sheetProgress(draft(picks), sheet)).toMatchObject({
      picked: sheet.bowls.length + 11, complete: false, detail: 'still need: name, email, entry name, tiebreaker',
    })
    expect(sheetProgress(draft({ ...picks, ...fields, email: 'pat@' }), sheet).detail).toBe('still need: email')
    expect(sheetProgress(draft({ ...picks, ...fields, tiebreaker: '' }), sheet).detail).toBe('still need: tiebreaker')
  })

  it('is ready to submit when everything passes', () => {
    expect(sheetProgress(draft({ bowlPicks: allBowls, bracket: fullBracket, ...fields }), sheet)).toMatchObject({
      complete: true, missing: [], detail: 'ready to submit',
    })
  })

  it('is ready only when the server\'s validator would accept the draft', () => {
    // Every game counted and every field fine, but a pick for a game that isn't on the sheet.
    const ghost = draft({ bowlPicks: { ...allBowls, ghost: 'x' }, bracket: fullBracket, ...fields })
    expect(sheetProgress(ghost, sheet)).toMatchObject({
      picked: sheet.bowls.length + 11, missing: [], complete: false, detail: 'check your picks',
    })
  })

  it('keeps counting games before it mentions fields', () => {
    const p = sheetProgress(draft({ bowlPicks: allBowls, bracket: { ...fullBracket, F: undefined } }), sheet)
    expect(p.detail).toBe('1 to go')
  })
})

describe('firstUnpicked', () => {
  const order = bowlDays(sheet.bowls, CT).flatMap(d => d.games)

  it('is the first bowl in display order without a pick', () => {
    expect(firstUnpicked(empty, sheet, CT)).toEqual({ kind: 'bowl', gameId: order[0].id })
    const firstTwo = { [order[0].id]: order[0].away!.id, [order[1].id]: order[1].home!.id }
    expect(firstUnpicked(draft({ bowlPicks: firstTwo }), sheet, CT)).toEqual({ kind: 'bowl', gameId: order[2].id })
  })

  it('then the first playoff game in bracket order', () => {
    expect(firstUnpicked(draft({ bowlPicks: allBowls }), sheet, CT)).toEqual({ kind: 'slot', slot: 'R1A' })
    expect(firstUnpicked(draft({ bowlPicks: allBowls, bracket: { R1A: s[8].id } }), sheet, CT)).toEqual({ kind: 'slot', slot: 'R1D' })
    expect(PLAYOFF_ORDER).toHaveLength(11)
  })

  it('then the first field that is not done, and nothing once complete', () => {
    const picks = { bowlPicks: allBowls, bracket: fullBracket }
    expect(firstUnpicked(draft(picks), sheet, CT)).toEqual({ kind: 'field', field: 'name' })
    expect(firstUnpicked(draft({ ...picks, ...fields, entryName: '' }), sheet, CT)).toEqual({ kind: 'field', field: 'entryName' })
    expect(firstUnpicked(draft({ ...picks, ...fields }), sheet, CT)).toBeNull()
  })

  it('maps each target to an element id', () => {
    expect(targetId({ kind: 'bowl', gameId: 'g1' })).toBe('bowl-g1')
    expect(targetId({ kind: 'slot', slot: 'QFA' })).toBe('slot-QFA')
    expect(targetId({ kind: 'field', field: 'entryName' })).toBe('field-entryName')
  })
})

describe('bowlPicked', () => {
  it('is true only for one of the game\'s two teams', () => {
    const g = sheet.bowls[0]
    expect(bowlPicked({ [g.id]: g.home!.id }, g)).toBe(true)
    expect(bowlPicked({ [g.id]: 'nope' }, g)).toBe(false)
    expect(bowlPicked({}, g)).toBe(false)
  })
})

describe('fieldErrors', () => {
  it('gives each failing field the server\'s message, and nothing once they pass', () => {
    expect(fieldErrors(draft({ ...fields, entryName: 'A', tiebreaker: '250' }), sheet)).toEqual({
      entryName: 'Entry name needs 2 to 40 characters.',
      tiebreaker: 'Tiebreaker must be a whole number from 0 to 200.',
    })
    expect(fieldErrors(draft(fields), sheet)).toEqual({})
    expect(fieldErrors(draft({ ...fields, tiebreaker: '0' }), sheet)).toEqual({})
  })
})

describe('the bracket', () => {
  const view = (picks: SlotPicks) => bracketView(s, sheet.playoff, picks, CT)
  const game = (picks: SlotPicks, slot: string) => view(picks).flatMap(r => r.games).find(g => g.slot === slot)!

  it('lays rounds out with paired games next to each other', () => {
    expect(view({}).map(r => [r.title, r.games.map(g => g.slot)])).toEqual([
      ['Round 1', ['R1A', 'R1D', 'R1B', 'R1C']],
      ['Quarterfinals', ['QFA', 'QFD', 'QFB', 'QFC']],
      ['Semifinals', ['SFA', 'SFB']],
      ['Championship', ['F']],
    ])
    expect(PLAYOFF_ORDER).toEqual(BRACKET_ROUNDS.flatMap(r => r.slots))
  })

  it('labels a game with its bowl and day, or its place in the bracket when there is no date', () => {
    expect(game({}, 'R1A').label).toBe('First Round · 8 vs 9 · Fri, Dec 19') // 2025-12-20T01:00Z is 7 PM Friday in Central
    expect(game({}, 'QFA').label).toBe('Rose Bowl · Thu, Jan 1')
    expect(slotLabel('QFB', undefined, CT)).toBe("Quarterfinal · 2 seed's game")
    expect(slotLabel('SFA', { name: 'Semifinal', kickoff_at: null, kickoff_tbd: false }, CT)).toBe("Semifinal · 1 and 4 seeds' side")
    expect(slotLabel('F', { name: 'National Championship', kickoff_at: null, kickoff_tbd: false }, CT)).toBe('Championship')
    // A time-TBD game keeps ESPN's date (midnight Eastern), not the Central day before.
    expect(slotLabel('SFA', { name: 'Peach Bowl', kickoff_at: '2027-01-09T05:00:00Z', kickoff_tbd: true }, CT)).toBe('Peach Bowl · Sat, Jan 9')
  })

  it('a fully ESPN-attached bracket has eleven distinct headings even when First Round games share a day', () => {
    // Put every First Round game on the same Central day.
    const sameDay = sheet.playoff.map(g => (g.slot?.startsWith('R1') ? { ...g, kickoff_at: '2025-12-20T18:00:00Z', kickoff_tbd: false } : g))
    const labels = bracketView(sheet.seeds, sameDay, {}, CT).flatMap(r => r.games.map(g => g.label))
    expect(new Set(labels).size).toBe(11)
    expect(labels).toContain('First Round · 8 vs 9 · Sat, Dec 20')
  })
  it('a First Round slot without a kickoff keeps the placeholder text', () => {
    expect(slotLabel('R1D', { name: 'First Round', kickoff_at: null, kickoff_tbd: false }, CT)).toBe('First Round · 5 vs 12')
  })

  it('a bracket of placeholder slots (no ESPN games yet) has eleven distinct headings', () => {
    const placeholders = buildSheet(pool25, 'P', rowsPlaceholders, 0)
    const labels = bracketView(s, placeholders.playoff, {}, CT).flatMap(r => r.games.map(g => [g.slot, g.label]))
    expect(Object.fromEntries(labels)).toEqual({
      R1A: 'First Round · 8 vs 9', R1D: 'First Round · 5 vs 12', R1B: 'First Round · 7 vs 10', R1C: 'First Round · 6 vs 11',
      QFA: "Quarterfinal · 1 seed's game", QFD: "Quarterfinal · 4 seed's game",
      QFB: "Quarterfinal · 2 seed's game", QFC: "Quarterfinal · 3 seed's game",
      SFA: "Semifinal · 1 and 4 seeds' side", SFB: "Semifinal · 2 and 3 seeds' side",
      F: 'Championship',
    })
    expect(new Set(labels.map(([, l]) => l)).size).toBe(11)
  })

  it('shows seeded teams, and what an undetermined side waits on', () => {
    const r1a = game({}, 'R1A')
    expect(r1a.sides.map(x => [x.seed, x.team?.name])).toEqual([[8, 'Oklahoma'], [9, 'Alabama']])
    const qfa = game({}, 'QFA')
    expect(qfa.sides.map(x => [x.seed, x.team?.name ?? x.placeholder])).toEqual([[1, 'Indiana'], [null, 'Your Round 1 pick']])
    expect(game({}, 'SFA').sides.map(x => x.team ?? x.placeholder)).toEqual(['Your quarterfinal pick', 'Your quarterfinal pick'])
    expect(game({}, 'F').sides[0].placeholder).toBe('Your semifinal pick')
    expect(game({ R1A: s[9].id }, 'QFA').sides[1].team?.name).toBe('Alabama')
    expect(game({ R1A: s[9].id }, 'R1A').pick).toBe(s[9].id)
  })

  it("carries ESPN's line only when the two teams shown are the two teams the line is for", () => {
    const withLine = (slot: string, line: string | null) =>
      sheet.playoff.map(g => (g.slot === slot ? { ...g, odds_details: line } : g))
    const lineOf = (playoff: SheetGame[], picks: SlotPicks, slot: string) =>
      bracketView(s, playoff, picks, CT).flatMap(r => r.games).find(g => g.slot === slot)!.line

    // A First Round game: both teams are the seeds, so the line shows whatever is picked.
    expect(lineOf(withLine('R1A', 'OU -1.5'), {}, 'R1A')).toBe('OU -1.5')
    expect(lineOf(withLine('R1A', 'OU -1.5'), { R1A: s[9].id }, 'R1A')).toBe('OU -1.5')
    expect(lineOf(sheet.playoff, {}, 'R1A')).toBeNull() // ESPN has no line yet
    expect(lineOf(withLine('R1A', '  '), {}, 'R1A')).toBeNull()

    // Home and away the other way round is still the same game.
    const flipped = withLine('R1A', 'OU -1.5').map(g => (g.slot === 'R1A' ? { ...g, home: g.away, away: g.home } : g))
    expect(lineOf(flipped, {}, 'R1A')).toBe('OU -1.5')

    // A later game: the line belongs to the real matchup, not to the one this person's picks made.
    const qf = withLine('QFA', 'IU -7.5').map(g => (g.slot === 'QFA' ? { ...g, home: s[1], away: s[9] } : g))
    expect(lineOf(qf, {}, 'QFA')).toBeNull()                 // one side still waits on a pick
    expect(lineOf(qf, { R1A: s[8].id }, 'QFA')).toBeNull()   // picked the team that is not in the real game
    expect(lineOf(qf, { R1A: s[9].id }, 'QFA')).toBe('IU -7.5')

    // A row ESPN has not filled (no teams) never shows a line.
    const empty = withLine('R1A', 'OU -1.5').map(g => (g.slot === 'R1A' ? { ...g, home: null, away: null } : g))
    expect(lineOf(empty, {}, 'R1A')).toBeNull()
  })

  it('changing a Round 1 pick clears only the later picks that relied on the old team', () => {
    const picks: SlotPicks = { ...fullBracket, QFA: s[8].id, SFA: s[8].id, F: s[8].id }
    const next = pickSlot(s, picks, 'R1A', s[9].id)
    expect(next).toEqual({ ...picks, R1A: s[9].id, QFA: undefined, SFA: undefined, F: undefined } as SlotPicks)
    expect(Object.keys(next).sort()).toEqual(['QFB', 'QFC', 'QFD', 'R1A', 'R1B', 'R1C', 'R1D', 'SFB'])
  })

  it('tapping the picked team clears it, and what relied on it', () => {
    const next = pickSlot(s, fullBracket, 'QFA', s[1].id)
    expect(next.QFA).toBeUndefined()
    expect(next.SFA).toBeUndefined()
    expect(next.F).toBeUndefined()
    expect(next.QFD).toBe(s[4].id)
  })

  it('names the champion from the final pick', () => {
    expect(championOf(s, fullBracket)?.name).toBe('Indiana')
    expect(championOf(s, {})).toBeNull()
  })
})
