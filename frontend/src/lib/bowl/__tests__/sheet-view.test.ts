import { describe, it, expect } from 'vitest'
import { buildSheet, reconcileDraft, type Draft, type SheetGame } from '../entry-rules'
import type { SlotPicks } from '../bracket'
import { PLAYOFF_ORDER, bowlDays, firstUnpicked, kickoffLabel, sheetProgress, targetId } from '../sheet-view'
import { pool25, rows2025 } from './helpers'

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
  it('groups by the Central calendar day, in kickoff order, with no-date games last', () => {
    const days = bowlDays([
      game('no-date', null),
      game('sun', '2026-12-13T18:00:00Z'),
      game('sat-night', '2026-12-13T03:00:00Z'), // 9 PM Saturday in Central
      game('sat-noon', '2026-12-12T18:00:00Z'),
      game('new-years-tbd', '2027-01-01T05:00:00Z', true), // ESPN's midnight-Eastern placeholder
    ])
    expect(days.map(d => [d.label, d.games.map(g => g.id)])).toEqual([
      ['Saturday, Dec 12', ['sat-noon', 'sat-night']],
      ['Sunday, Dec 13', ['sun']],
      ['Friday, Jan 1', ['new-years-tbd']],
      ['Date TBD', ['no-date']],
    ])
  })

  it('keeps every bowl of a real sheet, first day first', () => {
    const days = bowlDays(sheet.bowls)
    expect(days.flatMap(d => d.games)).toHaveLength(sheet.bowls.length)
    expect(days[0].label).toBe('Saturday, Dec 13') // 2025-12-14T01:00Z is 7 PM Saturday in Central
    expect(days[0].games[0].home?.name).toBe('Washington')
    expect(new Set(days.map(d => d.key)).size).toBe(days.length)
  })

  it('labels a kickoff with its Central time, or time TBD', () => {
    expect(kickoffLabel({ kickoff_at: '2026-12-13T03:00:00Z', kickoff_tbd: false })).toBe('9:00 PM')
    expect(kickoffLabel({ kickoff_at: '2027-01-01T05:00:00Z', kickoff_tbd: true })).toBe('time TBD')
    expect(kickoffLabel({ kickoff_at: null, kickoff_tbd: false })).toBe('time TBD')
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

  it('keeps counting games before it mentions fields', () => {
    const p = sheetProgress(draft({ bowlPicks: allBowls, bracket: { ...fullBracket, F: undefined } }), sheet)
    expect(p.detail).toBe('1 to go')
  })
})

describe('firstUnpicked', () => {
  const order = bowlDays(sheet.bowls).flatMap(d => d.games)

  it('is the first bowl in display order without a pick', () => {
    expect(firstUnpicked(empty, sheet)).toEqual({ kind: 'bowl', gameId: order[0].id })
    const firstTwo = { [order[0].id]: order[0].away!.id, [order[1].id]: order[1].home!.id }
    expect(firstUnpicked(draft({ bowlPicks: firstTwo }), sheet)).toEqual({ kind: 'bowl', gameId: order[2].id })
  })

  it('then the first playoff game in bracket order', () => {
    expect(firstUnpicked(draft({ bowlPicks: allBowls }), sheet)).toEqual({ kind: 'slot', slot: 'R1A' })
    expect(firstUnpicked(draft({ bowlPicks: allBowls, bracket: { R1A: s[8].id } }), sheet)).toEqual({ kind: 'slot', slot: 'R1D' })
    expect(PLAYOFF_ORDER).toHaveLength(11)
  })

  it('then the first field that is not done, and nothing once complete', () => {
    const picks = { bowlPicks: allBowls, bracket: fullBracket }
    expect(firstUnpicked(draft(picks), sheet)).toEqual({ kind: 'field', field: 'name' })
    expect(firstUnpicked(draft({ ...picks, ...fields, entryName: '' }), sheet)).toEqual({ kind: 'field', field: 'entryName' })
    expect(firstUnpicked(draft({ ...picks, ...fields }), sheet)).toBeNull()
  })

  it('maps each target to an element id', () => {
    expect(targetId({ kind: 'bowl', gameId: 'g1' })).toBe('bowl-g1')
    expect(targetId({ kind: 'slot', slot: 'QFA' })).toBe('slot-QFA')
    expect(targetId({ kind: 'field', field: 'entryName' })).toBe('field-entryName')
  })
})
