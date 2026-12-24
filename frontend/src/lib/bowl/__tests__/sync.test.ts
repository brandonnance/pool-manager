import { describe, it, expect, vi, afterEach } from 'vitest'
import { extractSeeds, type MappedBowlGame } from '../espn'
import { planSync, shouldLazySync, earliestIncludedKickoff, gamesInPlay, liveSyncDue, detachedSlotPatch, asSeeds, countedScoreGames, type BowlGameRow, type SyncPlan } from '../sync'
import { syncBowlPool, lazySyncBowlPool, claimBowlSync, MANUAL_SYNC_CLAIM_TTL_MS } from '../server'
import { SLOTS, type Slot, type TeamSnap } from '../bracket'
import fx25 from './fixtures/espn-postseason-2025-final.json'
import { y25, y26, NOW, pool, pool25, apply, rows2025, recordingAdmin, placeholderSlotRows } from './helpers'

const someRow = rows2025[0]

const POP_TARTS = '401778319' // Pop-Tarts Bowl: GT (away) at BYU (home), final
const popRow = rows2025.find(r => r.espn_event_id === POP_TARTS)!
const popEspn = y25.find(g => g.espn_event_id === POP_TARTS)!
const OTHER: TeamSnap = { id: '999', abbr: 'XXX', name: 'Other', rank: null, logo: null }
const OLD_PENDING = { kind: 'team_change', home_team: null, away_team: OTHER, detected_at: '2026-12-01T00:00:00.000Z' }
const withPop = (over: Partial<BowlGameRow>) => rows2025.map(r => (r.id === popRow.id ? { ...r, ...over } : r))
const popUpdate = (plan: ReturnType<typeof planSync>) => plan.updates.find(u => u.id === popRow.id)!.patch

describe('planSync', () => {
  it('first sync before selection (2026)', () => {
    const plan = planSync(pool({ season_year: 2026 }), [], y26, NOW, 0)
    expect(plan.inserts).toHaveLength(48) // 37 bowls + 11 slot rows
    expect(plan.inserts.filter(r => r.bracket_slot)).toHaveLength(11)
    expect(plan.inserts.find(r => r.bracket_slot === 'F')).toMatchObject({ espn_event_id: '401874322' })
    expect(plan.inserts.filter(r => r.bracket_slot && r.bracket_slot !== 'F').every(r => r.espn_event_id == null)).toBe(true)
    expect(plan.seeds).toBeNull() // {} equals {}
    expect(plan.lockAt).toBe('2026-12-12T17:00:00.000Z')
  })
  it('first sync with a full bracket (2025) attaches every slot', () => {
    const bySlot = Object.fromEntries(planSync(pool(), [], y25, NOW, 0).inserts.filter(r => r.bracket_slot).map(r => [r.bracket_slot, r.espn_event_id]))
    expect(bySlot).toEqual({ R1A:'401779840', R1B:'401779841', R1C:'401779842', R1D:'401779843',
      QFA:'401769072', QFB:'401769070', QFC:'401769073', QFD:'401769071', SFA:'401769074', SFB:'401769075', F:'401769076' })
  })
  it('second identical sync changes no teams and inserts nothing', () => {
    const first = planSync(pool(), [], y25, NOW, 0)
    expect(first.seeds).toEqual(extractSeeds(y25)); expect(first.lockAt).not.toBeNull()
    const rows = apply(first, [])
    const again = planSync(pool({ playoff_seeds: first.seeds as never, lock_at: first.lockAt }), rows, y25, NOW, 0)
    expect(again.inserts).toHaveLength(0)
    expect(again.updates.every(u => u.patch.pending_change == null)).toBe(true)
    expect(again.seeds).toBeNull(); expect(again.lockAt).toBeNull() // the pool already holds both
  })
  it('TBD → known fills in; once an entry exists, known → different is held as pending', () => {
    const tbd = withPop({ away_team: null })
    expect(popUpdate(planSync(pool(), tbd, y25, NOW, 1)).away_team).toMatchObject({ abbr: 'GT' })
    const u = popUpdate(planSync(pool(), withPop({ away_team: OTHER as never }), y25, NOW, 1))
    expect(u.away_team).toBeUndefined(); expect(u.home_team).toBeUndefined()
    expect(u.pending_change).toMatchObject({ kind: 'team_change', away_team: { abbr: 'GT' } })
    expect(u.home_score).toBe(25) // scores still sync
  })
  it('a stored final score stays when ESPN\'s reply has no score for it; a corrected one replaces it', () => {
    const say = (over: Partial<MappedBowlGame>) => popUpdate(planSync(pool(), rows2025, y25.map(g => (g.espn_event_id === POP_TARTS ? { ...g, ...over } : g)), NOW, 5))
    for (const status of ['in_progress', 'scheduled'] as const) {
      const u = say({ status, home_score: null, away_score: null, period: null, clock: null })
      for (const key of ['status', 'home_score', 'away_score', 'period', 'clock']) expect(u).not.toHaveProperty(key)
    }
    expect(say({ home_score: 28 })).toMatchObject({ status: 'final', home_score: 28 })
  })
  it('a canceled game does not keep the final score it had', () => {
    const gone = y25.map(g => (g.espn_event_id === POP_TARTS ? { ...g, canceled: true, status: 'scheduled' as const, home_score: null, away_score: null } : g))
    expect(popUpdate(planSync(pool(), rows2025, gone, NOW, 5))).toMatchObject({ status: 'scheduled', home_score: null, away_score: null })
  })
  it('a running score stays when a reply leaves it out', () => {
    const rows = rows2025.map(r => (r.espn_event_id === POP_TARTS ? { ...r, status: 'in_progress', home_score: 14, away_score: 7 } : r))
    const blank = y25.map(g => (g.espn_event_id === POP_TARTS ? { ...g, status: 'in_progress' as const, home_score: null, away_score: 7 } : g))
    const u = popUpdate(planSync(pool(), rows, blank, NOW, 5))
    expect(u).toMatchObject({ status: 'in_progress' })
    expect(u).not.toHaveProperty('home_score')
    expect(u).not.toHaveProperty('away_score')
  })
  it('a playoff row taking another game does not keep the score of the one it gave up', () => {
    const sfa = rows2025.find(r => r.bracket_slot === 'SFA')!
    const sfb = rows2025.find(r => r.bracket_slot === 'SFB')!
    const rows = rows2025.map(r => (r.id === sfa.id ? { ...r, espn_event_id: sfb.espn_event_id } : r.id === sfb.id ? { ...r, espn_event_id: sfa.espn_event_id } : r))
    const unscored = y25.map(g => (g.espn_event_id === sfa.espn_event_id ? { ...g, status: 'in_progress' as const, home_score: null, away_score: null } : g))
    expect(planSync(pool25, rows, unscored, NOW, 5).updates.find(u => u.id === sfa.id)!.patch).toMatchObject({ status: 'in_progress', home_score: null, away_score: null })
  })
  it('canceled is held as pending, even with no entries; a known line survives a sync without one', () => {
    const rows = rows2025.map(r => ({ ...r, odds_details: 'BYU -3', odds_provider: 'DraftKings' }))
    const canceled = y25.map(g => g.espn_event_id === POP_TARTS ? { ...g, canceled: true } : g)
    const u = popUpdate(planSync(pool(), rows, canceled, NOW, 0))
    expect(u.pending_change).toMatchObject({ kind: 'canceled' })
    expect('odds_details' in u).toBe(false)
  })
  it('a dropped row takes ESPN\'s changed teams directly and gets no pending change, even with 116 entries and entries open', () => {
    const rows = withPop({ included: false, away_team: OTHER as never })
    const u = popUpdate(planSync(pool({ entries_open: true }), rows, y25, NOW, 116))
    expect(u.away_team).toMatchObject({ abbr: 'GT' })
    expect(u.home_team).toMatchObject({ abbr: 'BYU' })
    expect(u.pending_change).toBeNull()
  })
  it('a dropped row ESPN marks canceled gets no pending change', () => {
    const canceled = y25.map(g => g.espn_event_id === POP_TARTS ? { ...g, canceled: true } : g)
    const u = popUpdate(planSync(pool({ entries_open: true }), withPop({ included: false }), canceled, NOW, 116))
    expect(u.pending_change).toBeNull()
  })
  it('a voided row keeps its stored teams and gets no pending change, for a swap or a cancellation', () => {
    const rows = withPop({ voided: true, away_team: OTHER as never })
    const u = popUpdate(planSync(pool(), rows, y25, NOW, 116))
    expect(u.away_team).toBeUndefined(); expect(u.home_team).toBeUndefined()
    expect(u.pending_change).toBeNull()
    expect(u.home_score).toBe(25) // scores still sync
    const canceled = y25.map(g => g.espn_event_id === POP_TARTS ? { ...g, canceled: true } : g)
    expect(popUpdate(planSync(pool(), rows, canceled, NOW, 116)).pending_change).toBeNull()
  })
  it('lock ignores excluded games and respects the override', () => {
    const rows = apply(planSync(pool({ season_year: 2026 }), [], y26, NOW, 0), [])
    const dropped = rows.map(r => r.espn_event_id === '401874421' ? { ...r, included: false } : r) // Celebration Bowl
    expect(planSync(pool({ season_year: 2026 }), dropped, y26, NOW, 0).lockAt).toBe('2026-12-15T22:30:00.000Z')
    expect(planSync(pool({ season_year: 2026, lock_at_override: true }), dropped, y26, NOW, 0).lockAt).toBeNull()
    expect(planSync(pool({ season_year: 2026, lock_at: '2026-12-12T17:00:00+00:00' }), rows, y26, NOW, 0).lockAt).toBeNull() // same instant, Postgres spelling
  })
})

describe('planSync: a bowl ESPN adds later', () => {
  // The earliest 2025 bowl, as if ESPN had only just listed it.
  const earliest = [...y25].filter(g => g.round === 'bowl').sort((a, b) => Date.parse(a.kickoff_at) - Date.parse(b.kickoff_at))[0]
  const existing = rows2025.filter(r => r.espn_event_id !== earliest.espn_event_id)
  const restLock = existing
    .filter(r => r.included && r.kickoff_at)
    .map(r => r.kickoff_at!)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0]
  const beforeLock = new Date(Date.parse(restLock) - 86_400_000) // the lock has not passed, so it may still move
  const plan = (over: Parameters<typeof pool>[0], entryCount: number) =>
    planSync(pool({ ...over, lock_at: restLock }), existing, y25, beforeLock, entryCount)
  const insertOf = (p: ReturnType<typeof planSync>) => p.inserts.find(i => i.espn_event_id === earliest.espn_event_id)!

  it('comes in dropped while entries are open, even with no entries yet, and does not move the lock', () => {
    const p = plan({ entries_open: true }, 0)
    expect(insertOf(p).included).toBe(false)
    expect(p.lockAt).toBeNull()
  })
  it('comes in dropped once an entry exists, even with entries closed', () => {
    expect(insertOf(plan({ entries_open: false }, 1)).included).toBe(false)
  })
  it('comes in included while entries are closed and there are none, and sets the lock', () => {
    const p = plan({ entries_open: false }, 0)
    expect(insertOf(p).included).toBe(true)
    expect(p.lockAt).toBe(earliest.kickoff_at)
  })
})

describe('planSync: team changes', () => {
  it('with no entries, a changed team is applied: the row takes ESPN\'s teams and an older pending is cleared', () => {
    const u = popUpdate(planSync(pool(), withPop({ away_team: OTHER as never, pending_change: OLD_PENDING as never }), y25, NOW, 0))
    expect(u.away_team).toEqual(popEspn.away_team)
    expect(u.home_team).toEqual(popEspn.home_team)
    expect(u.pending_change).toBeNull()
  })
  it('with no entries, a team ESPN turns back to TBD is applied too', () => {
    const tbd = y25.map(g => (g.espn_event_id === POP_TARTS ? { ...g, away_team: null } : g))
    const u = popUpdate(planSync(pool(), rows2025, tbd, NOW, 0))
    expect(u.away_team).toBeNull()
    expect(u.pending_change).toBeNull()
  })
  it('with one entry, the change is held as pending exactly as before (teams untouched, first detection kept)', () => {
    const u = popUpdate(planSync(pool(), withPop({ away_team: OTHER as never, pending_change: OLD_PENDING as never }), y25, NOW, 1))
    expect(u.away_team).toBeUndefined(); expect(u.home_team).toBeUndefined()
    expect(u.pending_change).toEqual({ kind: 'team_change', home_team: popEspn.home_team, away_team: popEspn.away_team, detected_at: OLD_PENDING.detected_at })
  })
  it('a home/away flip of the same two teams is applied with entries in, and the scores land on the right sides', () => {
    const flipped = withPop({ home_team: popRow.away_team, away_team: popRow.home_team, pending_change: OLD_PENDING as never })
    const u = popUpdate(planSync(pool(), flipped, y25, NOW, 5))
    expect(u.home_team).toEqual(popEspn.home_team)
    expect(u.away_team).toEqual(popEspn.away_team)
    expect(u.home_score).toBe(popEspn.home_score)
    expect(u.away_score).toBe(popEspn.away_score)
    expect(u.pending_change).toBeNull()
    const after = apply({ inserts: [], updates: [{ id: popRow.id, patch: u }], seeds: null, lockAt: null }, flipped).find(r => r.id === popRow.id)!
    expect((after.home_team as unknown as TeamSnap).abbr).toBe('BYU')
    expect(after.home_score).toBe(25)
  })
  it('one known team that only changed sides as ESPN names the second is applied as ESPN has it, with entries in or open, and nothing is held', () => {
    // Stored: GT at home, away unknown. ESPN: BYU at home, GT away. No team left the game.
    const oneSided = withPop({ home_team: popRow.away_team, away_team: null, pending_change: OLD_PENDING as never })
    for (const [entries_open, n] of [[false, 5], [true, 0], [true, 5]] as const) {
      const u = popUpdate(planSync(pool({ entries_open }), oneSided, y25, NOW, n))
      expect(u.home_team).toEqual(popEspn.home_team)
      expect(u.away_team).toEqual(popEspn.away_team)
      expect(u.pending_change).toBeNull()
    }
  })
  it('one known team replaced while the other side is named is still held as a team change, teams not written', () => {
    // Stored: Other at home, away unknown. ESPN: BYU at home, GT away. Other has left the game.
    const replaced = withPop({ home_team: OTHER as never, away_team: null })
    const u = popUpdate(planSync(pool(), replaced, y25, NOW, 5))
    expect(u.home_team).toBeUndefined(); expect(u.away_team).toBeUndefined()
    expect(u.pending_change).toMatchObject({ kind: 'team_change', home_team: popEspn.home_team, away_team: popEspn.away_team })
  })
  it('a known team ESPN now lists as TBD is still held, even with the other team staying on its side', () => {
    // Stored: BYU at home, GT away. ESPN: BYU at home, away unknown. GT has left the game.
    const tbd = y25.map(g => (g.espn_event_id === POP_TARTS ? { ...g, away_team: null } : g))
    const u = popUpdate(planSync(pool(), rows2025, tbd, NOW, 5))
    expect(u.home_team).toBeUndefined(); expect(u.away_team).toBeUndefined()
    expect(u.pending_change).toMatchObject({ kind: 'team_change', home_team: popEspn.home_team, away_team: null })
  })
  it('a voided row keeps its one stored team where it was when ESPN moves it to the other side', () => {
    const oneSided = withPop({ home_team: popRow.away_team, away_team: null, voided: true })
    const u = popUpdate(planSync(pool(), oneSided, y25, NOW, 5))
    expect(u.home_team).toBeUndefined(); expect(u.away_team).toBeUndefined()
    expect(u.pending_change).toBeNull()
  })
  it('with entries open and none yet, a changed team is held, not applied', () => {
    const u = popUpdate(planSync(pool({ entries_open: true }), withPop({ away_team: OTHER as never }), y25, NOW, 0))
    expect(u.away_team).toBeUndefined(); expect(u.home_team).toBeUndefined()
    expect(u.pending_change).toMatchObject({ kind: 'team_change' })
  })
  it('with entries open and none yet, a team ESPN turns back to TBD is held too', () => {
    const tbd = y25.map(g => (g.espn_event_id === POP_TARTS ? { ...g, away_team: null } : g))
    const u = popUpdate(planSync(pool({ entries_open: true }), rows2025, tbd, NOW, 0))
    expect(u.away_team).toBeUndefined()
    expect(u.pending_change).toMatchObject({ kind: 'team_change', away_team: null })
  })
  it('the way out: held while open with no entries, then applied and the pending cleared once entries are closed', () => {
    const changed = withPop({ away_team: OTHER as never })
    const held = planSync(pool({ entries_open: true }), changed, y25, NOW, 0)
    expect(popUpdate(held).pending_change).toMatchObject({ kind: 'team_change' })
    const afterHold = apply(held, changed)
    const applied = popUpdate(planSync(pool({ entries_open: false }), afterHold, y25, NOW, 0))
    expect(applied.away_team).toEqual(popEspn.away_team)
    expect(applied.home_team).toEqual(popEspn.home_team)
    expect(applied.pending_change).toBeNull()
  })
  it('a flip is applied in every state, entries open or not', () => {
    const flipped = withPop({ home_team: popRow.away_team, away_team: popRow.home_team })
    for (const [entries_open, n] of [[true, 0], [true, 3], [false, 3]] as const) {
      const u = popUpdate(planSync(pool({ entries_open }), flipped, y25, NOW, n))
      expect(u.home_team).toEqual(popEspn.home_team)
      expect(u.pending_change).toBeNull()
    }
  })
  it('a cancellation is not applied, even with no entries: teams stay and it is held', () => {
    const canceled = y25.map(g => (g.espn_event_id === POP_TARTS ? { ...g, canceled: true } : g))
    const u = popUpdate(planSync(pool(), withPop({ away_team: OTHER as never }), canceled, NOW, 0))
    expect(u.away_team).toBeUndefined(); expect(u.home_team).toBeUndefined()
    expect(u.pending_change).toMatchObject({ kind: 'canceled' })
  })
})

describe('planSync: a bowl ESPN stops listing', () => {
  // What happened to the 2026 Celebration Bowl: listed among the FBS bowls while its teams were
  // TBD, then moved out of that list once two FCS teams were named. The row was left as it was,
  // still included, still setting the lock time, with nothing said to the commissioner.
  const without = y25.filter(g => g.espn_event_id !== POP_TARTS)
  const open = (over: Partial<BowlGameRow> = {}) => withPop({ status: 'scheduled', ...over })

  it('is held for the commissioner as a cancellation marked unlisted, and nothing else about the row changes', () => {
    const plan = planSync(pool25, open(), without, NOW, 0)
    expect(popUpdate(plan)).toEqual({ pending_change: { kind: 'canceled', unlisted: true, detected_at: NOW.toISOString() } })
    expect(plan.inserts).toHaveLength(0)
    // Still included until the commissioner decides, so the lock is what it would be with the game listed.
    expect(plan.lockAt).toBe(planSync(pool25, open(), y25, NOW, 0).lockAt)
  })

  it('is held the same way with entries in, and keeps the time it was first noticed', () => {
    const first = '2026-12-07T09:00:00.000Z'
    const plan = planSync(pool25, open({ pending_change: { kind: 'canceled', unlisted: true, detected_at: first } }), without, NOW, 116)
    expect(popUpdate(plan)).toEqual({ pending_change: { kind: 'canceled', unlisted: true, detected_at: first } })
  })

  it('is cleared by the next sync that lists the game again', () => {
    const held = open({ pending_change: { kind: 'canceled', unlisted: true, detected_at: NOW.toISOString() } })
    expect(popUpdate(planSync(pool25, held, y25, NOW, 116)).pending_change).toBeNull()
  })

  it('says nothing for a game that is dropped, voided or already final', () => {
    for (const over of [{ included: false }, { voided: true }, { status: 'final' }] as Array<Partial<BowlGameRow>>) {
      const plan = planSync(pool25, withPop({ status: 'scheduled', ...over }), without, NOW, 116)
      expect(plan.updates.find(u => u.id === popRow.id)).toBeUndefined()
    }
  })

  it('says nothing for a playoff game: the bracket is not decided from one sync', () => {
    const final = rows2025.find(r => r.bracket_slot === 'F')!
    const plan = planSync(pool25, rows2025.map(r => (r.id === final.id ? { ...r, status: 'scheduled' } : r)), y25.filter(g => g.espn_event_id !== final.espn_event_id), NOW, 116)
    expect(plan.updates.find(u => u.id === final.id)).toBeUndefined()
  })

  it('says nothing when ESPN lists fewer than half the pool\'s games: that is a broken reply, not forty cancellations', () => {
    const scheduled = rows2025.map(r => ({ ...r, status: 'scheduled' }))
    const plan = planSync(pool25, scheduled, y25.slice(0, 5), NOW, 116)
    expect(plan.updates.filter(u => u.patch.pending_change)).toHaveLength(0)
  })
})

describe('planSync: attaching an ESPN event to an existing empty slot row', () => {
  const SFA_EVENT = '401769074'
  const sfa = rows2025.find(r => r.bracket_slot === 'SFA')!
  // The SFA row as the first sync left it: no event yet (the teams were TBD then).
  const existing = rows2025.map(r => r.id === sfa.id
    ? { ...r, espn_event_id: null, name: 'Semifinal', kickoff_at: null, home_team: null, away_team: null, home_score: null, away_score: null, status: 'scheduled', pending_change: null }
    : r)
  const plan = planSync(pool25, existing, y25, NOW, 3)

  it('updates the row in place: no second row, the event attached, ESPN\'s name and kickoff, nothing pending', () => {
    expect(plan.inserts).toHaveLength(0)
    const u = plan.updates.filter(x => x.patch.espn_event_id === SFA_EVENT)
    expect(u).toHaveLength(1)
    expect(u[0].id).toBe(sfa.id)
    expect(u[0].patch).toMatchObject({ espn_event_id: SFA_EVENT, name: sfa.name, kickoff_at: sfa.kickoff_at, pending_change: null })
    const after = apply(plan, existing)
    expect(after).toHaveLength(existing.length)
    expect(after.filter(r => r.bracket_slot === 'SFA')).toHaveLength(1)
    expect(after.filter(r => r.espn_event_id === SFA_EVENT)).toHaveLength(1)
    expect(after.find(r => r.id === sfa.id)!.pending_change).toBeNull()
  })

  it('leaves alone a slot row ESPN has already attached', () => {
    const again = planSync(pool25, apply(plan, existing), y25, NOW, 3)
    expect(again.inserts).toHaveLength(0)
    expect(again.updates.filter(x => x.patch.espn_event_id !== undefined)).toHaveLength(0)
  })
})

describe('planSync: the teams overrule the match', () => {
  const seed = (n: number): TeamSnap => ({ id: `seed-${n}`, abbr: `S${n}`, name: `Seed ${n}`, rank: n, logo: null })
  const SEEDS = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, seed(i + 1)]))
  const KICKOFF = '2027-01-09T00:30:00.000Z'
  const espnGame = (id: string, round: 'r1' | 'qf' | 'sf' | 'final', home: TeamSnap | null, away: TeamSnap | null = null): MappedBowlGame => ({
    espn_event_id: id, name: `Game ${id}`, round, kickoff_at: KICKOFF, kickoff_tbd: false, home_team: home, away_team: away,
    home_score: null, away_score: null, status: 'scheduled', canceled: false, period: null, clock: null, odds_details: null, odds_provider: null,
  })
  type Held = { event: string; home?: TeamSnap; away?: TeamSnap }
  /** The eleven slot rows (ids `slot-<slot>`), the named slots holding an ESPN game and any stored teams. */
  const slotRows = (held: Partial<Record<Slot, Held>>): BowlGameRow[] =>
    placeholderSlotRows.map(r => {
      const h = held[r.bracket_slot as Slot]
      if (!h) return r
      return { ...r, espn_event_id: h.event, name: `Game ${h.event}`, kickoff_at: KICKOFF, home_team: (h.home ?? null) as never, away_team: (h.away ?? null) as never }
    })
  const sync = (rows: BowlGameRow[], espn: MappedBowlGame[], over: { entries_open?: boolean; entryCount?: number } = {}) =>
    planSync(pool({ playoff_seeds: SEEDS as never, seeds_confirmed: true, entries_open: over.entries_open ?? true }), rows, espn, NOW, over.entryCount ?? 5)
  const patchOf = (plan: SyncPlan, slot: Slot) => plan.updates.find(u => u.id === `slot-${slot}`)?.patch
  const eventAt = (rows: BowlGameRow[], slot: Slot) => rows.find(r => r.bracket_slot === slot)!.espn_event_id

  const cases = {
    semifinal: (over?: Parameters<typeof sync>[2]) => {
      const rows = slotRows({ SFA: { event: 'E1' } })
      return { rows, plan: sync(rows, [espnGame('E1', 'sf', seed(2))], over) }
    },
    otherNamesNobody: () => {
      const rows = slotRows({ SFA: { event: 'E1' }, SFB: { event: 'E2' } })
      return { rows, plan: sync(rows, [espnGame('E1', 'sf', seed(3)), espnGame('E2', 'sf', null)]) }
    },
    swap: () => {
      const rows = slotRows({ SFA: { event: 'E1', home: seed(2) }, SFB: { event: 'E2', home: seed(1) } })
      return { rows, plan: sync(rows, [espnGame('E1', 'sf', seed(2)), espnGame('E2', 'sf', seed(1))]) }
    },
    backed: () => {
      const rows = slotRows({ SFA: { event: 'E1' }, SFB: { event: 'E2', home: seed(2) } })
      return { rows, plan: sync(rows, [espnGame('E1', 'sf', seed(3)), espnGame('E2', 'sf', seed(2))]) }
    },
    quarterfinal: () => {
      const rows = slotRows({ QFA: { event: 'E5' } })
      return { rows, plan: sync(rows, [espnGame('E5', 'qf', seed(2))]) }
    },
    notASeed: () => {
      const rows = slotRows({ SFA: { event: 'E1', home: seed(1), away: seed(4) } })
      return { rows, plan: sync(rows, [espnGame('E1', 'sf', OTHER, seed(4))]) }
    },
    twoRows: () => {
      const rows = slotRows({ SFA: { event: 'E1', home: seed(1), away: seed(4) } })
      return { rows, plan: sync(rows, [espnGame('E1', 'sf', seed(1), seed(2))]) }
    },
    championship: () => {
      const rows = slotRows({ F: { event: 'E9' } })
      return { rows, plan: sync(rows, [espnGame('E9', 'final', seed(2), seed(3))]) }
    },
  }

  it('moves a semifinal game to the other row when ESPN names a team from that row\'s side', () => {
    // With or without entries, entries open or closed.
    for (const over of [{}, { entries_open: false, entryCount: 0 }, { entries_open: false, entryCount: 3 }, { entries_open: true, entryCount: 0 }]) {
      const { plan } = cases.semifinal(over)
      expect(patchOf(plan, 'SFA')).toEqual(detachedSlotPatch('sf'))
      expect(patchOf(plan, 'SFA')).toMatchObject({ espn_event_id: null, kickoff_at: null, home_team: null })
      expect(patchOf(plan, 'SFB')).toMatchObject({ espn_event_id: 'E1', home_team: seed(2), pending_change: null, kickoff_at: KICKOFF })
    }
  })

  it('leaves the wrongly matched row unmatched when the other game names no team yet', () => {
    const { rows, plan } = cases.otherNamesNobody()
    expect(patchOf(plan, 'SFB')).toMatchObject({ espn_event_id: 'E1', home_team: seed(3), away_team: null, name: 'Game E1', pending_change: null })
    expect(patchOf(plan, 'SFA')).toEqual(detachedSlotPatch('sf'))
    const after = apply(plan, rows)
    expect(eventAt(after, 'SFA')).toBeNull()
    expect(after.filter(r => r.espn_event_id === 'E2')).toHaveLength(0)
  })

  it('swaps two games matched to each other\'s rows, holding neither as a team change', () => {
    const { rows, plan } = cases.swap()
    expect(patchOf(plan, 'SFA')).toMatchObject({ espn_event_id: 'E2', home_team: seed(1), pending_change: null })
    expect(patchOf(plan, 'SFB')).toMatchObject({ espn_event_id: 'E1', home_team: seed(2), pending_change: null })
    const after = apply(plan, rows)
    expect([eventAt(after, 'SFA'), eventAt(after, 'SFB')]).toEqual(['E2', 'E1'])
  })

  it('does not take a game from a row a named team backs', () => {
    const { rows, plan } = cases.backed()
    expect(patchOf(plan, 'SFA')).toMatchObject({ espn_event_id: null })
    expect(patchOf(plan, 'SFB')).toMatchObject({ home_team: seed(2), pending_change: null })
    const after = apply(plan, rows)
    expect(eventAt(after, 'SFB')).toBe('E2')
    expect(eventAt(after, 'SFA')).toBeNull()
  })

  it('moves a quarterfinal the same way', () => {
    const { rows, plan } = cases.quarterfinal()
    expect(patchOf(plan, 'QFA')).toEqual(detachedSlotPatch('qf'))
    expect(patchOf(plan, 'QFB')).toMatchObject({ espn_event_id: 'E5', home_team: seed(2), pending_change: null })
    const after = apply(plan, rows)
    expect([eventAt(after, 'QFA'), eventAt(after, 'QFB')]).toEqual([null, 'E5'])
  })

  it('moves nothing when a named team is not one of the twelve seeds', () => {
    const { rows, plan } = cases.notASeed()
    const after = apply(plan, rows)
    for (const slot of SLOTS) expect(eventAt(after, slot)).toBe(eventAt(rows, slot))
    // The existing rule still holds the changed team for the commissioner.
    expect(patchOf(plan, 'SFA')).toMatchObject({ pending_change: { kind: 'team_change', home_team: OTHER, away_team: seed(4) } })
    expect(patchOf(plan, 'SFA')).not.toHaveProperty('home_team')
  })

  it('moves nothing when the named teams belong to two different rows', () => {
    const { rows, plan } = cases.twoRows()
    const after = apply(plan, rows)
    for (const slot of SLOTS) expect(eventAt(after, slot)).toBe(eventAt(rows, slot))
    expect(patchOf(plan, 'SFA')).toMatchObject({ pending_change: { kind: 'team_change', home_team: seed(1), away_team: seed(2) } })
    expect(patchOf(plan, 'SFA')).not.toHaveProperty('away_team')
  })

  it('never moves the championship', () => {
    const { rows, plan } = cases.championship()
    expect(patchOf(plan, 'F')).toMatchObject({ home_team: seed(2), away_team: seed(3), pending_change: null })
    expect(patchOf(plan, 'F')).not.toHaveProperty('espn_event_id')
    expect(patchOf(plan, 'SFB')).toBeUndefined()
    const after = apply(plan, rows)
    expect(eventAt(after, 'F')).toBe('E9')
    expect(eventAt(after, 'SFB')).toBeNull()
  })

  it('writes at most one update per row', () => {
    for (const make of Object.values(cases)) {
      const ids = make().plan.updates.map(u => u.id)
      expect(new Set(ids).size).toBe(ids.length)
    }
  })
})

describe('insert shape', () => {
  it.each([['2026', pool({ season_year: 2026 }), y26], ['2025', pool(), y25]] as const)(
    '%s first sync: every insert carries the same keys',
    (_label, p, mapped) => {
      const { inserts } = planSync(p, [], mapped, NOW, 0)
      const keySets = new Set(inserts.map(r => Object.keys(r).sort().join(',')))
      expect(keySets.size).toBe(1)
      expect(inserts.every(r => r.included != null && r.kickoff_tbd != null && r.status != null)).toBe(true)
    },
  )
})

describe('syncBowlPool', () => {
  afterEach(() => vi.restoreAllMocks())
  const espn = { fetch: async () => ({ events: fx25.events }) }

  it('a database error is reported by its message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const message = 'relation "bowl_games" does not exist'
    const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: [], gamesError: { message } })
    const r2 = await syncBowlPool(stub as never, 'p1', espn)
    expect(r2).toEqual({ ok: false, error: message })
    expect(stub.writes.at(-1)).toEqual({ table: 'bowl_pools', op: 'update', values: { last_sync_error: message }, where: { id: 'p1' } })
  })
  it('a failed entry count stops the sync before it writes any game', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const message = 'could not count entries'
    const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: rows2025, entriesError: { message } })
    expect(await syncBowlPool(stub as never, 'p1', espn)).toEqual({ ok: false, error: message })
    expect(stub.writes.every(w => w.table === 'bowl_pools')).toBe(true)
  })
  it('ESPN failure touches nothing but the error field', async () => {
    const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: [someRow] })
    const r = await syncBowlPool(stub as never, 'p1', { fetch: async () => { throw new Error('ESPN 503 Service Unavailable') } })
    expect(r).toEqual({ ok: false, error: 'ESPN 503 Service Unavailable' })
    expect(stub.writes).toEqual([{ table: 'bowl_pools', op: 'update', values: { last_sync_error: 'ESPN 503 Service Unavailable' }, where: { id: 'p1' } }])
  })
  it('an empty ESPN response is a failure, not a wipe', async () => {
    const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: [someRow] })
    const r = await syncBowlPool(stub as never, 'p1', { fetch: async () => ({ events: [] }) })
    expect(r.ok).toBe(false); expect(stub.writes.every(w => w.table === 'bowl_pools')).toBe(true)
  })
  it('decides team changes from the pool\'s real entry count', async () => {
    const games = withPop({ away_team: OTHER as never })
    const gameWrite = (stub: ReturnType<typeof recordingAdmin>) =>
      stub.writes.find(w => w.table === 'bowl_games' && w.where.id === popRow.id)!.values as Record<string, unknown>
    const none = recordingAdmin({ pool: pool25, games, entryCount: 0 })
    await syncBowlPool(none as never, pool25.id, espn)
    expect(gameWrite(none)).toMatchObject({ away_team: popEspn.away_team, pending_change: null })
    const some = recordingAdmin({ pool: pool25, games, entryCount: 2 })
    await syncBowlPool(some as never, pool25.id, espn)
    expect(gameWrite(some)).toMatchObject({ pending_change: { kind: 'team_change' } })
    expect(gameWrite(some)).not.toHaveProperty('away_team')
  })
  it('an unknown entry count (null, no error) is treated as having entries: the change is held', async () => {
    const stub = recordingAdmin({ pool: pool25, games: withPop({ away_team: OTHER as never }), entryCountNull: true })
    await syncBowlPool(stub as never, pool25.id, espn)
    const w = stub.writes.find(x => x.table === 'bowl_games' && x.where.id === popRow.id)!.values as Record<string, unknown>
    expect(w).toMatchObject({ pending_change: { kind: 'team_change' } })
    expect(w).not.toHaveProperty('away_team')
  })
  it('a reply listing none of the pool\'s games is a failed check: nothing is added or changed', async () => {
    const elsewhere = rows2025.map((r, i) => (r.espn_event_id ? { ...r, espn_event_id: `other-${i}` } : r))
    const stub = recordingAdmin({ pool: pool25, games: elsewhere, entryCount: 5 })
    const r = await syncBowlPool(stub as never, pool25.id, espn)
    expect(r).toEqual({ ok: false, error: "ESPN listed none of the pool's games" })
    expect(stub.writes.filter(w => w.table === 'bowl_games')).toEqual([])
  })
  describe('writes only the rows ESPN changed', () => {
    /** A row as the database hands it back: jsonb keys in its own order, timestamps with +00:00. */
    const asStored = (r: BowlGameRow): BowlGameRow => {
      const reversed = (v: unknown) => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse()) : v)
      return {
        ...r, home_team: reversed(r.home_team) as never, away_team: reversed(r.away_team) as never,
        kickoff_at: r.kickoff_at && r.kickoff_at.replace('.000Z', '+00:00'), last_synced_at: '2026-12-01T00:00:00+00:00',
      }
    }
    const stored = rows2025.map(asStored)
    const gameWrites = (stub: ReturnType<typeof recordingAdmin>) => stub.writes.filter(w => w.table === 'bowl_games')

    it('nothing changed: no game is written, and the pool is still stamped as checked', async () => {
      const stub = recordingAdmin({ pool: pool25, games: stored, entryCount: 5 })
      expect(await syncBowlPool(stub as never, pool25.id, espn)).toEqual({ ok: true, games: stored.length, pending: 0 })
      expect(gameWrites(stub)).toEqual([])
      expect(stub.writes.at(-1)).toMatchObject({ table: 'bowl_pools', values: { last_synced_at: expect.any(String), last_sync_error: null } })
    })
    it.each<[string, Partial<BowlGameRow>, Partial<BowlGameRow>]>([
      ['a score', { home_score: 3, status: 'in_progress' }, { home_score: 25, status: 'final' }],
      ['the clock', { clock: '4:12' }, { clock: popEspn.clock }],
      ['a kickoff', { kickoff_at: '2025-12-01T00:00:00+00:00' }, { kickoff_at: popEspn.kickoff_at }],
      ['a team', { away_team: null }, { away_team: popEspn.away_team as never }],
      ['a held change ESPN took back', { pending_change: OLD_PENDING as never }, { pending_change: null }],
    ])('%s changed on one game: that game alone is written', async (_what, before, after) => {
      const games = stored.map(r => (r.id === popRow.id ? { ...r, ...before } : r))
      const stub = recordingAdmin({ pool: pool25, games, entryCount: 5 })
      expect(await syncBowlPool(stub as never, pool25.id, espn)).toMatchObject({ ok: true })
      expect(gameWrites(stub).map(w => w.where.id)).toEqual([popRow.id])
      expect(gameWrites(stub)[0].values).toMatchObject(after)
    })
  })
  it('writes followed seeds only while they are unconfirmed, in the same statement as that check', async () => {
    const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: rows2025 })
    expect(await syncBowlPool(stub as never, 'p1', espn)).toMatchObject({ ok: true })
    const poolWrites = stub.writes.filter(w => w.table === 'bowl_pools')
    const seedWrites = poolWrites.filter(w => 'playoff_seeds' in (w.values as object))
    expect(seedWrites).toEqual([
      { table: 'bowl_pools', op: 'update', values: { playoff_seeds: extractSeeds(y25) }, where: { id: 'p1', seeds_confirmed: false } },
    ])
    // The rest of the pool's sync state is written whatever the seeds' state.
    expect(poolWrites.find(w => 'last_synced_at' in (w.values as object))!.where).toEqual({ id: 'p1' })
  })
  describe('a playoff game the plan moves lets go of its old row first', () => {
    const sfa = rows2025.find(r => r.bracket_slot === 'SFA')!
    const sfb = rows2025.find(r => r.bracket_slot === 'SFB')!
    const E_SFA = sfa.espn_event_id!
    const E_SFB = sfb.espn_event_id!
    const holding = (over: Record<string, Partial<BowlGameRow>>) => rows2025.map(r => (over[r.id] ? ({ ...r, ...over[r.id] } as BowlGameRow) : r))
    // Each row holds the other's game and, synced from it, the other's teams.
    const swapped = holding({
      [sfa.id]: { espn_event_id: E_SFB, home_team: sfb.home_team, away_team: sfb.away_team },
      [sfb.id]: { espn_event_id: E_SFA, home_team: sfa.home_team, away_team: sfa.away_team },
    })
    // The let-go write leaves a semifinal row fully unmatched.
    const RELEASE = detachedSlotPatch('sf')
    const isRelease = (w: { values: unknown }) => JSON.stringify(w.values) === JSON.stringify(RELEASE)
    const isTake = (w: { table: string; values: unknown }) =>
      w.table === 'bowl_games' && typeof (w.values as { espn_event_id?: unknown }).espn_event_id === 'string'
    const gameWrites = (stub: ReturnType<typeof recordingAdmin>) => stub.writes.filter(w => w.table === 'bowl_games' && w.op === 'update')
    const releaseAt = (stub: ReturnType<typeof recordingAdmin>, id: string) =>
      stub.writes.findIndex(w => w.table === 'bowl_games' && w.where.id === id && isRelease(w))
    const takeAt = (stub: ReturnType<typeof recordingAdmin>, id: string, event: string) =>
      stub.writes.findIndex(w => w.table === 'bowl_games' && w.where.id === id && (w.values as { espn_event_id?: string | null }).espn_event_id === event)
    const TAKE_FAILED = 'network error'
    /** The swap, with the first write that takes a game failing: both rows have let go, neither has taken. */
    const halfAppliedSwap = async () => {
      const stub = recordingAdmin({ pool: pool25, games: swapped, entryCount: 5, writeError: w => (isTake(w) ? { message: TAKE_FAILED } : null) })
      return { stub, result: await syncBowlPool(stub as never, pool25.id, espn) }
    }

    it('a move to an unmatched row: the old row lets go before the receiving row is written', async () => {
      // SFA holds SFB's game, SFB is unmatched, and ESPN no longer lists SFA's own game.
      const games = holding({ [sfa.id]: { espn_event_id: E_SFB }, [sfb.id]: detachedSlotPatch('sf') as Partial<BowlGameRow> })
      const events = (fx25.events as Array<{ id: string }>).filter(e => e.id !== E_SFA)
      const stub = recordingAdmin({ pool: pool25, games, entryCount: 5 })
      expect(await syncBowlPool(stub as never, pool25.id, { fetch: async () => ({ events }) })).toMatchObject({ ok: true })
      const released = releaseAt(stub, sfa.id)
      expect(released).toBeGreaterThanOrEqual(0)
      expect(released).toBeLessThan(takeAt(stub, sfb.id, E_SFB))
    })

    it('a swap of two rows: both let go before either takes the other\'s game', async () => {
      const stub = recordingAdmin({ pool: pool25, games: swapped, entryCount: 5 })
      expect(await syncBowlPool(stub as never, pool25.id, espn)).toMatchObject({ ok: true })
      const releases = [releaseAt(stub, sfa.id), releaseAt(stub, sfb.id)]
      const takes = [takeAt(stub, sfa.id, E_SFA), takeAt(stub, sfb.id, E_SFB)]
      expect(Math.min(...releases)).toBeGreaterThanOrEqual(0)
      expect(Math.min(...takes)).toBeGreaterThanOrEqual(0)
      expect(Math.max(...releases)).toBeLessThan(Math.min(...takes))
    })

    it('an ordinary sync, or one that only fills an unmatched row, writes nothing extra', async () => {
      const emptySfa = holding({ [sfa.id]: detachedSlotPatch('sf') as Partial<BowlGameRow> })
      for (const games of [rows2025, emptySfa]) {
        const stub = recordingAdmin({ pool: pool25, games, entryCount: 5 })
        expect(await syncBowlPool(stub as never, pool25.id, espn)).toMatchObject({ ok: true })
        const ids = gameWrites(stub).map(w => w.where.id)
        expect(new Set(ids).size).toBe(ids.length) // one write per row
        expect(gameWrites(stub).some(isRelease)).toBe(false)
      }
    })

    it('a failed let-go write fails the sync and records the error, before any row takes a game', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const message = 'duplicate key value violates unique constraint'
      const stub = recordingAdmin({
        pool: pool25, games: swapped, entryCount: 5,
        writeError: w => (w.table === 'bowl_games' && isRelease(w) ? { message } : null),
      })
      expect(await syncBowlPool(stub as never, pool25.id, espn)).toEqual({ ok: false, error: message })
      expect(stub.writes.at(-1)).toEqual({ table: 'bowl_pools', op: 'update', values: { last_sync_error: message }, where: { id: pool25.id } })
      expect(gameWrites(stub).filter(w => (w.values as { espn_event_id?: string | null }).espn_event_id)).toHaveLength(0)
    })

    it('a write that fails after the let-go phase leaves every row that let go fully unmatched', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { stub, result } = await halfAppliedSwap()
      expect(result).toEqual({ ok: false, error: TAKE_FAILED })
      expect(stub.writes.at(-1)).toEqual({ table: 'bowl_pools', op: 'update', values: { last_sync_error: TAKE_FAILED }, where: { id: pool25.id } })
      // The failure came after the let-go phase, and each row that let go was written the whole detached patch.
      const failedAt = stub.writes.findIndex(isTake)
      const letGo = stub.writes.slice(0, failedAt).filter(w => w.table === 'bowl_games' && isRelease(w))
      expect(letGo.map(w => w.where.id).sort()).toEqual([sfa.id, sfb.id].sort())
      for (const w of letGo) expect(w.values).toEqual(detachedSlotPatch('sf'))
    })

    it('the next sync matches a half-applied swap cleanly: each game on its row, with its teams, nothing held', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { stub } = await halfAppliedSwap()
      // The rows as the database holds them: every write before the failed one landed.
      const state = stub.writes
        .slice(0, stub.writes.findIndex(isTake))
        .filter(w => w.table === 'bowl_games' && w.op === 'update')
        .reduce((rows, w) => rows.map(r => (r.id === w.where.id ? ({ ...r, ...(w.values as object) } as BowlGameRow) : r)), swapped)
      expect([sfa, sfb].map(r => state.find(s => s.id === r.id)!.espn_event_id)).toEqual([null, null])
      const next = planSync(pool25, state, y25, NOW, 5)
      const patch = (id: string) => next.updates.find(u => u.id === id)!.patch
      expect(patch(sfa.id)).toMatchObject({ espn_event_id: E_SFA, home_team: sfa.home_team, away_team: sfa.away_team, pending_change: null })
      expect(patch(sfb.id)).toMatchObject({ espn_event_id: E_SFB, home_team: sfb.home_team, away_team: sfb.away_team, pending_change: null })
    })
  })
  it('writes no seeds once they are confirmed', async () => {
    const stub = recordingAdmin({ pool: pool25, games: rows2025 })
    await syncBowlPool(stub as never, pool25.id, espn)
    expect(stub.writes.some(w => 'playoff_seeds' in (w.values as object))).toBe(false)
  })
  it('shouldLazySync', () => {
    const at = (min: number) => new Date(Date.parse('2026-12-08T12:00:00Z') + min * 60_000)
    expect(shouldLazySync({ last_synced_at: null }, at(0))).toBe(false) // the commissioner runs the first sync
    expect(shouldLazySync({ last_synced_at: '2026-12-08T12:00:00+00:00' }, at(14))).toBe(false)
    expect(shouldLazySync({ last_synced_at: '2026-12-08T12:00:00+00:00' }, at(16))).toBe(true)
  })
  it('a request that loses the claim never calls ESPN', async () => {
    const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: [someRow], claimWins: false }) // the conditional update returns no row
    let fetched = 0
    expect(await lazySyncBowlPool(stub as never, 'p1', { fetch: async () => { fetched++; return { events: [] } } })).toBe(false)
    expect(fetched).toBe(0)
  })
  describe('claim length', () => {
    const claimedAgo = (s: number) => pool({ id: 'p1', sync_claimed_at: new Date(NOW.getTime() - s * 1000).toISOString() })
    const run = async (claimedSecondsAgo: number, deps: { claimTtlMs?: number } = {}) => {
      const stub = recordingAdmin({ pool: claimedAgo(claimedSecondsAgo), games: rows2025 })
      return lazySyncBowlPool(stub as never, 'p1', { now: NOW, ...espn, ...deps })
    }
    it('a shorter claimTtlMs lets a 30-second-old claim be taken', async () => {
      expect(await run(30, { claimTtlMs: 25_000 })).toBe(true)
    })
    it('a shorter claimTtlMs still holds a 20-second-old claim', async () => {
      expect(await run(20, { claimTtlMs: 25_000 })).toBe(false)
    })
    it('with no claimTtlMs a 30-second-old claim is still held', async () => {
      expect(await run(30)).toBe(false)
    })
  })
})

describe('claimBowlSync', () => {
  afterEach(() => vi.restoreAllMocks())
  const claimedAgo = (s: number | null) =>
    recordingAdmin({ pool: pool({ id: 'p1', sync_claimed_at: s === null ? null : new Date(NOW.getTime() - s * 1000).toISOString() }), games: [] })

  it('takes a free claim: stamps now on the pool, and only on that pool', async () => {
    const stub = claimedAgo(null)
    expect(await claimBowlSync(stub as never, 'p1', NOW)).toBe('claimed')
    expect(stub.writes).toEqual([{ table: 'bowl_pools', op: 'update', values: { sync_claimed_at: NOW.toISOString() }, where: { id: 'p1' } }])
  })
  it('is busy while a claim younger than 60 seconds is held, unless a shorter length is given', async () => {
    expect(await claimBowlSync(claimedAgo(30) as never, 'p1', NOW)).toBe('busy')
    expect(await claimBowlSync(claimedAgo(61) as never, 'p1', NOW)).toBe('claimed')
    expect(MANUAL_SYNC_CLAIM_TTL_MS).toBe(15_000)
    expect(await claimBowlSync(claimedAgo(10) as never, 'p1', NOW, MANUAL_SYNC_CLAIM_TTL_MS)).toBe('busy')
    expect(await claimBowlSync(claimedAgo(20) as never, 'p1', NOW, MANUAL_SYNC_CLAIM_TTL_MS)).toBe('claimed')
  })
  it('answers error, and never throws, when the claim cannot be written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const b = { update: () => b, eq: () => b, or: () => b, select: () => b, maybeSingle: async () => ({ data: null, error: { message: 'db down' } }) }
    expect(await claimBowlSync({ from: () => b } as never, 'p1', NOW)).toBe('error')
    const throwing = { from: () => { throw new Error('boom') } }
    expect(await claimBowlSync(throwing as never, 'p1', NOW)).toBe('error')
  })
})

describe('detachedSlotPatch and a seed correction', () => {
  it('lets a slot row go: placeholder name, no event, teams, kickoff, scores or pending change', () => {
    expect(detachedSlotPatch('qf')).toEqual({
      name: 'Quarterfinal',
      espn_event_id: null,
      home_team: null,
      away_team: null,
      kickoff_at: null,
      kickoff_tbd: false,
      status: 'scheduled',
      home_score: null,
      away_score: null,
      period: null,
      clock: null,
      odds_details: null,
      odds_provider: null,
      pending_change: null,
    })
    expect(detachedSlotPatch('r1').name).toBe('First Round')
    expect(detachedSlotPatch('sf').name).toBe('Semifinal')
    expect(detachedSlotPatch('final').name).toBe('National Championship')
  })

  const detached = rows2025.map(r => (r.round === 'bowl' ? r : { ...r, ...detachedSlotPatch(r.round as 'r1' | 'qf' | 'sf' | 'final') }) as BowlGameRow)
  const r1Events = y25.filter(g => g.round === 'r1')
  const slotOf = (rows: BowlGameRow[], eventId: string) => rows.find(r => r.espn_event_id === eventId)?.bracket_slot
  const swapped = (pairs: Array<[number, number]>) => {
    let s = asSeeds(pool25.playoff_seeds)
    const base = asSeeds(pool25.playoff_seeds)
    for (const [a, b] of pairs) s = { ...s, [a]: { ...base[b]!, rank: a }, [b]: { ...base[a]!, rank: b } }
    return s
  }

  it('with the same seeds every playoff event goes back to the slot it held', () => {
    const plan = planSync(pool25, detached, y25, NOW, 0)
    const after = apply(plan, detached)
    for (const r of rows2025.filter(r => r.round !== 'bowl' && r.espn_event_id)) {
      expect(slotOf(after, r.espn_event_id!)).toBe(r.bracket_slot)
    }
  })

  it('with seeds 8 and 9 swapped the 8-v-9 event still lands in R1A', () => {
    const p = { ...pool25, playoff_seeds: swapped([[8, 9]]) as never }
    const after = apply(planSync(p, detached, y25, NOW, 0), detached)
    const original = rows2025.filter(r => r.round === 'r1').find(r => r.bracket_slot === 'R1A')!
    expect(slotOf(after, original.espn_event_id!)).toBe('R1A')
  })

  it('with 5<->6 and 11<->12 swapped the two First Round events trade R1D and R1C', () => {
    const p = { ...pool25, playoff_seeds: swapped([[5, 6], [11, 12]]) as never }
    const after = apply(planSync(p, detached, y25, NOW, 0), detached)
    const was = (slot: string) => rows2025.find(r => r.bracket_slot === slot)!.espn_event_id!
    expect(r1Events.length).toBe(4)
    expect(slotOf(after, was('R1D'))).toBe('R1C')
    expect(slotOf(after, was('R1C'))).toBe('R1D')
    expect(slotOf(after, was('R1A'))).toBe('R1A')
    expect(slotOf(after, was('R1B'))).toBe('R1B')
  })
})

describe('planSync: a lock that has passed never moves', () => {
  const first = earliestIncludedKickoff(rows2025)!
  const locked = pool({ ...pool25, lock_at: first })
  const firstRow = rows2025.find(r => r.kickoff_at && Date.parse(r.kickoff_at) === Date.parse(first))!
  const after = new Date(Date.parse(first) + 3600_000)
  const before = new Date(Date.parse(first) - 3600_000)
  it('leaves lock_at alone when the first game was voided after the lock', () => {
    const existing = rows2025.map(r => (r.id === firstRow.id ? { ...r, voided: true } : r))
    expect(planSync(locked, existing, y25, after, 2).lockAt).toBeNull()
  })
  it('leaves lock_at alone when ESPN moves the first kickoff after the lock', () => {
    const moved = y25.map(g => (g.espn_event_id === firstRow.espn_event_id ? { ...g, kickoff_at: new Date(Date.parse(first) + 86_400_000).toISOString() } : g))
    expect(planSync(locked, rows2025, moved, after, 2).lockAt).toBeNull()
  })
  it('still moves lock_at before the lock when the first kickoff changes', () => {
    const existing = rows2025.map(r => (r.id === firstRow.id ? { ...r, voided: true } : r))
    const next = earliestIncludedKickoff(existing)!
    expect(next).not.toBe(first)
    expect(planSync(locked, existing, y25, before, 0).lockAt).toBe(next)
  })
})

describe('gamesInPlay / liveSyncDue', () => {
  const at = (min: number) => new Date(NOW.getTime() + min * 60_000).toISOString()
  const g = (over: Partial<{ included: boolean; voided: boolean; status: string; kickoff_at: string | null }>) =>
    ({ included: true, voided: false, status: 'scheduled', kickoff_at: at(600), ...over })
  it('is true for an in-progress game whatever its kickoff', () => {
    expect(gamesInPlay([g({ status: 'in_progress', kickoff_at: at(-60 * 20) })], NOW)).toBe(true)
    expect(gamesInPlay([g({ status: 'in_progress', kickoff_at: null })], NOW)).toBe(true)
  })
  it('is true from 10 minutes before a kickoff', () => {
    expect(gamesInPlay([g({ kickoff_at: at(9) })], NOW)).toBe(true)
    expect(gamesInPlay([g({ kickoff_at: at(11) })], NOW)).toBe(false)
  })
  it('is false once every started game is final', () => {
    expect(gamesInPlay([g({ status: 'final', kickoff_at: at(-180) }), g({ kickoff_at: at(600) })], NOW)).toBe(false)
  })
  it('ignores dropped and voided games', () => {
    expect(gamesInPlay([g({ included: false, status: 'in_progress' }), g({ voided: true, kickoff_at: at(5) })], NOW)).toBe(false)
  })
  it('stops watching a game still scheduled 8 hours after its kickoff', () => {
    expect(gamesInPlay([g({ kickoff_at: at(-7 * 60) })], NOW)).toBe(true)
    expect(gamesInPlay([g({ kickoff_at: at(-9 * 60) })], NOW)).toBe(false)
  })
  it('liveSyncDue needs a sync older than 30 seconds', () => {
    const live = [g({ status: 'in_progress' })]
    const synced = (s: number) => ({ last_synced_at: new Date(NOW.getTime() - s * 1000).toISOString() })
    expect(liveSyncDue(synced(29), live, NOW)).toBe(false)
    expect(liveSyncDue(synced(31), live, NOW)).toBe(true)
    expect(liveSyncDue({ last_synced_at: null }, live, NOW)).toBe(true)
    expect(liveSyncDue(synced(31), [g({})], NOW)).toBe(false) // nothing in play
  })
})

describe('countedScoreGames', () => {
  it('maps the counted rows to what the scoring code reads, teams and scores included, and leaves dropped rows out', () => {
    const final = rows2025.find(r => r.bracket_slot === 'F')!
    const dropped = { ...popRow, included: false }
    const voided = { ...rows2025.find(r => r.round === 'bowl' && r.id !== popRow.id)!, voided: true }
    const got = countedScoreGames([final, dropped, voided])
    expect(got).toEqual([
      {
        id: final.id, round: 'final', status: 'final', voided: false,
        home: final.home_team, away: final.away_team, homeScore: final.home_score, awayScore: final.away_score,
      },
      {
        id: voided.id, round: 'bowl', status: voided.status, voided: true,
        home: voided.home_team, away: voided.away_team, homeScore: voided.home_score, awayScore: voided.away_score,
      },
    ])
    expect(countedScoreGames([{ ...final, home_team: null, away_team: null }])[0]).toMatchObject({ home: null, away: null })
  })
})
