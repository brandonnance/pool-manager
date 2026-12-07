import { describe, it, expect } from 'vitest'
import type { MappedBowlGame } from '../espn'
import type { Seeds, Slot, TeamSnap } from '../bracket'
import { detachedSlotPatch, type BowlGameRow } from '../sync'
import { MATCH_ERRORS, canUnmatch, planMatch, planUnmatch, slotOptions } from '../slot-match'
import { placeholderSlotRows, rows2025 } from './helpers'

const seed = (n: number): TeamSnap => ({ id: `seed-${n}`, abbr: `S${n}`, name: `Seed ${n}`, rank: n, logo: null })
const SEEDS: Partial<Seeds> = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, seed(i + 1)]))
const NOT_A_SEED: TeamSnap = { id: '999', abbr: 'XXX', name: 'Other', rank: null, logo: null }

const espnGame = (
  id: string,
  round: MappedBowlGame['round'],
  over: Partial<MappedBowlGame> = {},
): MappedBowlGame => ({
  espn_event_id: id, name: `Game ${id}`, round, kickoff_at: '2027-01-15T00:30:00.000Z', kickoff_tbd: false,
  home_team: null, away_team: null, home_score: null, away_score: null, status: 'scheduled', canceled: false,
  period: null, clock: null, odds_details: null, odds_provider: null, ...over,
})

type Held = { event: string; home?: TeamSnap; away?: TeamSnap }
/** The eleven slot rows (ids `slot-<slot>`), the named slots holding an ESPN game and any stored teams. */
const slotRows = (held: Partial<Record<Slot, Held>> = {}): BowlGameRow[] =>
  placeholderSlotRows.map(r => {
    const h = held[r.bracket_slot as Slot]
    if (!h) return r
    return { ...r, espn_event_id: h.event, name: `Game ${h.event}`, kickoff_at: '2027-01-15T00:30:00.000Z', home_team: (h.home ?? null) as never, away_team: (h.away ?? null) as never }
  })
const rowAt = (rows: BowlGameRow[], slot: Slot) => rows.find(r => r.bracket_slot === slot)!
const bowlRow = { ...rows2025.find(r => r.round === 'bowl')!, id: 'bowl-1' }

describe('slotOptions', () => {
  it('lists the round\'s ESPN playoff games no row holds, by kickoff', () => {
    const rows = slotRows()
    const mapped = [
      espnGame('E2', 'sf', { name: 'Allstate Sugar Bowl', kickoff_at: '2027-01-16T00:30:00.000Z' }),
      espnGame('E1', 'sf', { name: 'Capital One Orange Bowl', kickoff_at: '2027-01-15T00:30:00.000Z', kickoff_tbd: true }),
      espnGame('E3', 'sf', { name: 'Cotton Bowl', kickoff_at: '2027-01-16T00:30:00.000Z' }), // same kickoff as E2: by name
    ]
    expect(slotOptions(rowAt(rows, 'SFA'), rows, mapped, SEEDS)).toEqual([
      { espnEventId: 'E1', name: 'Capital One Orange Bowl', kickoffAt: '2027-01-15T00:30:00.000Z', kickoffTbd: true, teams: [] },
      { espnEventId: 'E2', name: 'Allstate Sugar Bowl', kickoffAt: '2027-01-16T00:30:00.000Z', kickoffTbd: false, teams: [] },
      { espnEventId: 'E3', name: 'Cotton Bowl', kickoffAt: '2027-01-16T00:30:00.000Z', kickoffTbd: false, teams: [] },
    ])
  })

  it('leaves out a game another row holds, a game of another round and a bowl', () => {
    const rows = [...slotRows({ SFB: { event: 'E2' } }), bowlRow]
    const mapped = [
      espnGame('E1', 'sf'),
      espnGame('E2', 'sf'), // SFB holds it
      espnGame('E5', 'qf'),
      espnGame('B1', 'bowl'),
      espnGame(bowlRow.espn_event_id!, 'sf'), // held by a bowl row of the pool
    ]
    expect(slotOptions(rowAt(rows, 'SFA'), rows, mapped, SEEDS).map(o => o.espnEventId)).toEqual(['E1'])
  })

  it('leaves out a game whose named team belongs to another row, and keeps one whose team belongs to this row', () => {
    const rows = slotRows()
    const mapped = [
      espnGame('E1', 'sf', { home_team: seed(2) }), // the 2 seed's side: SFB
      espnGame('E2', 'sf', { home_team: seed(1), away_team: seed(4) }), // both from SFA's side
    ]
    expect(slotOptions(rowAt(rows, 'SFA'), rows, mapped, SEEDS)).toEqual([
      expect.objectContaining({ espnEventId: 'E2', teams: ['S4', 'S1'] }), // away first
    ])
    expect(slotOptions(rowAt(rows, 'SFB'), rows, mapped, SEEDS).map(o => o.espnEventId)).toEqual(['E1'])
  })

  it('leaves out a game naming a team that is not a seed, or teams from both sides', () => {
    const rows = slotRows()
    const mapped = [
      espnGame('E1', 'sf', { home_team: NOT_A_SEED }),
      espnGame('E2', 'sf', { home_team: seed(1), away_team: seed(2) }),
    ]
    expect(slotOptions(rowAt(rows, 'SFA'), rows, mapped, SEEDS)).toEqual([])
  })

  it('lists nothing for a bowl row or a matched row', () => {
    const rows = [...slotRows({ SFB: { event: 'E2' } }), bowlRow]
    const mapped = [espnGame('E1', 'sf'), espnGame('B1', 'bowl')]
    expect(slotOptions(bowlRow, rows, mapped, SEEDS)).toEqual([])
    expect(slotOptions(rowAt(rows, 'SFB'), rows, mapped, SEEDS)).toEqual([])
  })
})

describe('planMatch', () => {
  const plan = (rows: BowlGameRow[], gameId: string, espnEventId: string, mapped: MappedBowlGame[]) =>
    planMatch({ games: rows, gameId, espnEventId, mapped, seeds: SEEDS })

  it('planMatch accepts a listed, free game of the row\'s round', () => {
    const rows = slotRows()
    const mapped = [espnGame('E1', 'sf'), espnGame('E2', 'sf', { home_team: seed(4) }), espnGame('E9', 'final', { home_team: seed(2) })]
    expect(plan(rows, 'slot-SFA', 'E1', mapped)).toEqual({ ok: true, espnEventId: 'E1' })
    expect(plan(rows, 'slot-SFA', 'E2', mapped)).toEqual({ ok: true, espnEventId: 'E2' }) // the 4 seed is on SFA's side
    expect(plan(rows, 'slot-F', 'E9', mapped)).toEqual({ ok: true, espnEventId: 'E9' })
  })

  it('planMatch refuses each bad case with its message and status', () => {
    const rows = [...slotRows({ SFB: { event: 'E2' } }), bowlRow]
    const mapped = [
      espnGame('E1', 'sf'),
      espnGame('E2', 'sf'),
      espnGame('E3', 'sf', { home_team: seed(2) }),
      espnGame('E5', 'qf'),
      espnGame('B1', 'bowl'),
    ]
    const refused = (status: number, error: string) => ({ ok: false, status, error })
    expect(plan(rows, 'no-such-row', 'E1', mapped)).toEqual(refused(404, MATCH_ERRORS.notFound))
    expect(plan(rows, 'bowl-1', 'E1', mapped)).toEqual(refused(400, MATCH_ERRORS.notPlayoff))
    expect(plan(rows, 'slot-SFB', 'E1', mapped)).toEqual(refused(409, MATCH_ERRORS.alreadyMatched))
    expect(plan(rows, 'slot-SFA', 'E404', mapped)).toEqual(refused(409, MATCH_ERRORS.notListed)) // not in ESPN's list
    expect(plan(rows, 'slot-SFA', 'E5', mapped)).toEqual(refused(409, MATCH_ERRORS.notListed)) // another round
    expect(plan(rows, 'slot-SFA', 'B1', mapped)).toEqual(refused(409, MATCH_ERRORS.notListed)) // a bowl
    expect(plan(rows, 'slot-SFA', 'E2', mapped)).toEqual(refused(409, MATCH_ERRORS.takenElsewhere))
    expect(plan(rows, 'slot-SFA', 'E3', mapped)).toEqual(refused(409, MATCH_ERRORS.wrongSide))
  })

  it('planMatch refuses in order: a matched row before an unlisted game, a held game before the wrong side', () => {
    const rows = slotRows({ SFA: { event: 'E1' }, SFB: { event: 'E3' } })
    const mapped = [espnGame('E1', 'sf'), espnGame('E3', 'sf', { home_team: seed(2) })]
    expect(plan(rows, 'slot-SFA', 'E404', mapped)).toMatchObject({ error: MATCH_ERRORS.alreadyMatched })
    expect(plan(slotRows({ SFB: { event: 'E3' } }), 'slot-SFA', 'E3', mapped)).toMatchObject({ error: MATCH_ERRORS.takenElsewhere })
  })
})

describe('unmatching', () => {
  it('canUnmatch is true only for a matched playoff row with no team named, never the championship', () => {
    const rows = slotRows({
      R1A: { event: 'E1' }, QFA: { event: 'E5' }, SFA: { event: 'E7' },
      SFB: { event: 'E8', home: seed(2) }, F: { event: 'E9' },
    })
    expect(canUnmatch(rowAt(rows, 'R1A'))).toBe(true)
    expect(canUnmatch(rowAt(rows, 'QFA'))).toBe(true)
    expect(canUnmatch(rowAt(rows, 'SFA'))).toBe(true)
    expect(canUnmatch(rowAt(rows, 'SFB'))).toBe(false) // a team backs it
    expect(canUnmatch({ ...rowAt(rows, 'SFA'), away_team: seed(4) as never })).toBe(false)
    expect(canUnmatch(rowAt(rows, 'F'))).toBe(false) // the championship
    expect(canUnmatch(rowAt(rows, 'QFB'))).toBe(false) // not matched
    expect(canUnmatch(bowlRow)).toBe(false)
  })

  it('planUnmatch returns the detached patch for such a row and refuses a row with a team (409 backedByTeams)', () => {
    const rows = [...slotRows({ QFA: { event: 'E5' }, SFA: { event: 'E7' }, SFB: { event: 'E8', home: seed(2) }, F: { event: 'E9' } }), bowlRow]
    expect(planUnmatch({ games: rows, gameId: 'slot-SFA' })).toEqual({ ok: true, patch: detachedSlotPatch('sf') })
    expect(planUnmatch({ games: rows, gameId: 'slot-QFA' })).toEqual({ ok: true, patch: detachedSlotPatch('qf') })
    expect(planUnmatch({ games: rows, gameId: 'slot-SFB' })).toEqual({ ok: false, status: 409, error: MATCH_ERRORS.backedByTeams })
  })

  it('planUnmatch refuses a missing row, a bowl and the championship; a row already unmatched stays as it is', () => {
    const rows = [...slotRows({ F: { event: 'E9' } }), bowlRow]
    expect(planUnmatch({ games: rows, gameId: 'no-such-row' })).toEqual({ ok: false, status: 404, error: MATCH_ERRORS.notFound })
    expect(planUnmatch({ games: rows, gameId: 'bowl-1' })).toEqual({ ok: false, status: 400, error: MATCH_ERRORS.notPlayoff })
    expect(planUnmatch({ games: rows, gameId: 'slot-F' })).toEqual({ ok: false, status: 409, error: MATCH_ERRORS.backedByTeams })
    // Someone else unmatched it since the page loaded: the reply is the state asked for.
    expect(planUnmatch({ games: rows, gameId: 'slot-SFA' })).toEqual({ ok: true, patch: detachedSlotPatch('sf') })
  })
})
