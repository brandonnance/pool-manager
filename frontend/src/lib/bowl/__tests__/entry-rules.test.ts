import { describe, it, expect } from 'vitest'
import {
  ENTRY_STALE_SHEET_MESSAGE, ENTRY_STATE_LABEL, beforeLock, bowlStatusTag, buildSheet, entryState, missingPicks, normalizeEmail, normalizeEntryName, openEntriesBlockers, reconcileDraft,
  NOT_OVER_ERROR, sheetVersion, validateRepick, validateSubmission,
  type Sheet, type SubmissionInput,
} from '../entry-rules'
import { SLOTS, type SlotPicks, type TeamSnap } from '../bracket'
import { pool, pool25, rows2025, seeds25 } from './helpers'

const T = new Date('2026-12-08T12:00:00Z')
const lock = '2026-12-12T17:00:00.000Z'

describe('entry rules', () => {
  it('entryState', () => {
    expect(entryState({ entries_open: true, lock_at: lock }, 'open', T)).toBe('open')
    expect(entryState({ entries_open: false, lock_at: lock }, 'open', T)).toBe('not_open')
    expect(entryState({ entries_open: true, lock_at: lock }, 'draft', T)).toBe('not_open')
    expect(entryState({ entries_open: true, lock_at: null }, 'open', T)).toBe('not_open')
    expect(entryState({ entries_open: true, lock_at: lock }, 'open', new Date(lock))).toBe('locked') // the instant of kickoff
    expect(entryState({ entries_open: false, lock_at: lock }, 'open', new Date('2026-12-13T00:00:00Z'))).toBe('locked')
  })

  it('bowlStatusTag: the pool page header says what the settings card says, not the generic "open"', () => {
    // A new pool: created with status 'open', entries never opened, no lock yet.
    expect(bowlStatusTag({ entries_open: false, lock_at: null }, 'open', T)).toEqual({ status: 'draft', label: 'Not open yet' })
    expect(bowlStatusTag({ entries_open: false, lock_at: lock }, 'open', T)).toEqual({ status: 'draft', label: 'Not open yet' })
    expect(bowlStatusTag({ entries_open: true, lock_at: lock }, 'open', T)).toEqual({ status: 'open', label: 'Accepting entries' })
    expect(bowlStatusTag({ entries_open: true, lock_at: lock }, 'open', new Date(lock))).toEqual({ status: 'locked', label: 'Locked' })
    // The words are the settings card's, from the one map.
    expect(ENTRY_STATE_LABEL).toEqual({ open: 'Accepting entries', not_open: 'Not open yet', locked: 'Locked' })
  })

  it('bowlStatusTag reads Final with the completed look for a completed pool', () => {
    expect(bowlStatusTag({ entries_open: true, lock_at: lock }, 'completed', new Date('2026-12-30T00:00:00Z'))).toEqual({ status: 'completed', label: 'Final' })
    expect(NOT_OVER_ERROR).toBe('The pool is not over yet. Every game must be final or voided.')
  })

  it('openEntriesBlockers', () => {
    const ok = pool({ playoff_seeds: seeds25 as never, seeds_confirmed: true, lock_at: lock })
    expect(openEntriesBlockers(ok, rows2025, T)).toEqual([])
    expect(openEntriesBlockers(ok, [], T)).toEqual(['Sync the schedule from ESPN first.'])
    const tbd = rows2025.map(r => (r.name === 'Pop-Tarts Bowl' ? { ...r, away_team: null } : r))
    expect(openEntriesBlockers(ok, tbd, T)).toEqual(["Pop-Tarts Bowl doesn't have both teams yet. Wait for it or drop it."])
    expect(openEntriesBlockers(ok, tbd.map(r => (r.name === 'Pop-Tarts Bowl' ? { ...r, included: false } : r)), T)).toEqual([])
    expect(openEntriesBlockers({ ...ok, seeds_confirmed: false }, rows2025, T)).toEqual(['Confirm the 12 playoff seeds.'])
    expect(openEntriesBlockers({ ...ok, playoff_seeds: {} as never }, rows2025, T)).toEqual(["The playoff field isn't set yet (need all 12 seeds)."])
    expect(openEntriesBlockers(ok, rows2025, new Date(lock))).toEqual(['The first game has already kicked off.'])
  })

  describe('openEntriesBlockers on a phone-sized list', () => {
    const ok = pool({ playoff_seeds: seeds25 as never, seeds_confirmed: true, lock_at: lock })
    const noTeams = (n: number) => {
      let left = n
      return rows2025.map(r => (r.round === 'bowl' && r.included && !r.voided && left-- > 0 ? { ...r, away_team: null, home_team: null } : r))
    }

    it('collapses many games without teams into one line, keeping the order of the other lines', () => {
      const bowlCount = rows2025.filter(r => r.round === 'bowl' && r.included && !r.voided).length
      const all = noTeams(bowlCount)
      expect(openEntriesBlockers({ ...ok, seeds_confirmed: false }, all, new Date(lock))).toEqual([
        `${bowlCount} games don't have both teams yet. Wait for them or drop them.`,
        'Confirm the 12 playoff seeds.',
        'The first game has already kicked off.',
      ])
    })
    it('counts exactly the games missing a team', () => {
      expect(openEntriesBlockers(ok, noTeams(4), T)).toEqual(["4 games don't have both teams yet. Wait for them or drop them."])
    })
    it('keeps one line per game for three or fewer', () => {
      const lines = openEntriesBlockers(ok, noTeams(3), T)
      expect(lines).toHaveLength(3)
      for (const l of lines) expect(l).toMatch(/ doesn't have both teams yet\. Wait for it or drop it\.$/)
    })
    it('lock_at null with no bowls: only the sync line', () => {
      expect(openEntriesBlockers({ ...ok, lock_at: null }, [], T)).toEqual(['Sync the schedule from ESPN first.'])
    })
    it('lock_at null with included bowls: says no kickoff time, not kicked off', () => {
      expect(openEntriesBlockers({ ...ok, lock_at: null }, rows2025, T)).toEqual(['No included game has a kickoff time yet.'])
    })
    it('lock_at in the past: kicked off', () => {
      expect(openEntriesBlockers(ok, rows2025, new Date('2026-12-13T00:00:00Z'))).toEqual(['The first game has already kicked off.'])
    })
  })

  describe('entry sheet', () => {
    const sheet = buildSheet(pool25, 'P', rows2025, 0)
    function good(): SubmissionInput {
      const bowlPicks: Record<string, string> = {}
      for (const g of sheet.bowls) bowlPicks[g.id] = g.away!.id
      bowlPicks[sheet.bowls[0].id] = sheet.bowls[0].home!.id
      const s = sheet.seeds
      const bracket: SlotPicks = {
        R1A: s[8].id, R1B: s[7].id, R1C: s[6].id, R1D: s[5].id,
        QFA: s[1].id, QFB: s[2].id, QFC: s[3].id, QFD: s[4].id,
        SFA: s[1].id, SFB: s[2].id, F: s[1].id,
      }
      return { name: 'Pat', email: 'pat@example.com', entryName: 'Pat Picks', tiebreaker: 50, bowlPicks, bracket, version: sheet.version }
    }

    it('buildSheet', () => {
      expect(sheet.bowls).toHaveLength(35); expect(sheet.playoff.map(g => g.slot)).toEqual(SLOTS)
      expect(buildSheet(pool25, 'P', rows2025.map(r => r.name === 'Pop-Tarts Bowl' ? { ...r, included: false } : r), 0).bowls).toHaveLength(34)
    })
    it('accepts and normalizes', () => {
      const r = validateSubmission({ ...good(), name: '  Pat Smith ', email: ' Pat@Example.COM ', entryName: '  Hail   Mary  Hank ', tiebreaker: '52' }, sheet)
      expect(r.ok).toBe(true)
      if (r.ok) { expect(r.value).toMatchObject({ name: 'Pat Smith', email: 'pat@example.com', entryName: 'Hail Mary Hank', tiebreaker: 52 }); expect(r.value.picks).toHaveLength(46) }
    })
    it('entry names: tabs and newlines are spaces, invisible format characters are dropped', () => {
      const entryName = (name: string) => {
        const r = validateSubmission({ ...good(), entryName: name }, sheet)
        return r.ok ? r.value.entryName : null
      }
      expect(entryName('Hail\tMary')).toBe('Hail Mary')
      expect(entryName('Hail\r\nMary\nHank')).toBe('Hail Mary Hank')
      expect(entryName('Pat\u200b Picks')).toBe('Pat Picks')
      expect(entryName('Pat\u202e Picks\u2066')).toBe('Pat Picks')
      expect(entryName('Pat\u200b Picks')).toBe(entryName('Pat Picks'))
      expect(entryName('Pat\u200d\ufeffPicks')).toBe('PatPicks')
      // Only such characters: nothing is left, so the length rule fails.
      expect(entryName('\u200b\u200b\u202e')).toBeNull()
      expect(entryName('a\u200b')).toBeNull()
      expect(normalizeEntryName(' Hail\u00a0 \tMary ')).toBe('Hail Mary')
    })
    it('a person\'s name goes through the entry name\'s normalizer, and keeps its own length rule and message', () => {
      const run = (name: string) => validateSubmission({ ...good(), name }, sheet)
      const name = (raw: string) => { const r = run(raw); return r.ok ? r.value.name : null }
      expect(name('Pat​ Smith')).toBe('Pat Smith')
      expect(name('‮Pat⁦ Smith﻿')).toBe('Pat Smith')
      expect(name('Pat​ Smith')).toBe(normalizeEntryName('Pat​ Smith'))
      expect(name('Pat\tSmith')).toBe('Pat Smith')
      expect(name('P')).toBe('P') // one character is a name; an entry name needs two
      expect(name('x'.repeat(60))).toBe('x'.repeat(60))
      // Only invisible characters: nothing is left, so it is not a name.
      expect(run('​‍‮')).toMatchObject({ ok: false, errors: [{ code: 'name', message: 'Enter your name.' }] })
      expect(run('x'.repeat(61))).toMatchObject({ ok: false, errors: [{ code: 'name', message: 'Enter your name.' }] })
    })
    it('field errors', () => {
      const codes = (over: Partial<SubmissionInput>) => { const r = validateSubmission({ ...good(), ...over }, sheet); return r.ok ? [] : r.errors.map(e => e.code) }
      expect(codes({ name: '  ' })).toEqual(['name'])
      expect(codes({ email: 'pat@' })).toEqual(['email'])
      expect(codes({ entryName: 'x' })).toEqual(['entry_name'])
      expect(codes({ entryName: 'y'.repeat(41) })).toEqual(['entry_name'])
      for (const t of ['', 'abc', -1, 201, 5.5]) expect(codes({ tiebreaker: t })).toEqual(['tiebreaker'])
      expect(codes({ tiebreaker: 52 })).toEqual([])
    })
    it('pick errors', () => {
      const g = sheet.bowls[3]
      const missing = good(); delete missing.bowlPicks[g.id]
      expect(validateSubmission(missing, sheet)).toMatchObject({ ok: false, errors: [{ code: 'missing_pick', gameId: g.id }] })
      expect(validateSubmission({ ...good(), bowlPicks: { ...good().bowlPicks, [g.id]: 'nope' } }, sheet)).toMatchObject({ ok: false, errors: [{ code: 'invalid_pick', gameId: g.id }] })
      expect(validateSubmission({ ...good(), bowlPicks: { ...good().bowlPicks, ghost: 'x' } }, sheet)).toMatchObject({ ok: false, errors: [{ code: 'invalid_pick', gameId: 'ghost' }] })
      expect(validateSubmission({ ...good(), bracket: { ...good().bracket, F: undefined } }, sheet)).toMatchObject({ ok: false, errors: [{ code: 'bracket', slot: 'F' }] })
    })
    it('a changed sheet is the only error reported', () => {
      const r = validateSubmission({ ...good(), version: 'old', name: '' }, sheet)
      expect(r).toMatchObject({ ok: false, errors: [{ code: 'stale_sheet' }] }); if (!r.ok) expect(r.errors).toHaveLength(1)
    })
    it('sheetVersion tracks what a pick depends on', () => {
      const swap = rows2025.map(r => r.name === 'Pop-Tarts Bowl' ? { ...r, away_team: { ...(r.away_team as unknown as TeamSnap), id: '999' } } : r)
      expect(buildSheet(pool25, 'P', swap, 0).version).not.toBe(sheet.version)
      expect(buildSheet(pool25, 'P', rows2025.map(r => ({ ...r, odds_details: 'X -1', home_score: 3 })), 9).version).toBe(sheet.version)
    })
    it('sheetVersion ignores which side a team is listed on, but not which teams', () => {
      const flipped = rows2025.map(r => r.name === 'Pop-Tarts Bowl' ? { ...r, home_team: r.away_team, away_team: r.home_team } : r)
      expect(buildSheet(pool25, 'P', flipped, 0).version).toBe(sheet.version)
      const other = rows2025.map(r => r.name === 'Pop-Tarts Bowl' ? { ...r, home_team: { ...(r.home_team as unknown as TeamSnap), id: '998' } } : r)
      expect(buildSheet(pool25, 'P', other, 0).version).not.toBe(sheet.version)
    })
    it('reconcileDraft keeps what still applies', () => {
      const g = sheet.bowls[0], h = sheet.bowls[1]
      const d = reconcileDraft({ name: 'Pat', bowlPicks: { [g.id]: g.home!.id, [h.id]: 'gone-team', ghost: 'x' }, bracket: { R1A: sheet.seeds[9].id, QFA: sheet.seeds[8].id } }, sheet)
      expect(d.bowlPicks).toEqual({ [g.id]: g.home!.id })
      expect(d.bracket).toEqual({ R1A: sheet.seeds[9].id })
      expect(d).toMatchObject({ name: 'Pat', email: '', entryName: '', tiebreaker: '' })
      expect(reconcileDraft(null, sheet)).toEqual({ name: '', email: '', entryName: '', tiebreaker: '', bowlPicks: {}, bracket: {} })
    })
    it('reconcileDraft survives malformed data', () => {
      const bad = { name: 5, email: null, tiebreaker: {}, bowlPicks: [1], bracket: 'x' } as never
      expect(reconcileDraft(bad, sheet)).toEqual({ name: '', email: '', entryName: '', tiebreaker: '', bowlPicks: {}, bracket: {} })
    })
    it('error order puts fields before picks before bracket', () => {
      const r = validateSubmission({ ...good(), name: '', bowlPicks: {}, bracket: {} }, sheet)
      expect(r.ok).toBe(false)
      if (!r.ok) { expect(r.errors[0].code).toBe('name'); expect(r.errors.at(-1)?.code).toBe('bracket') }
    })

    describe('hostile input', () => {
      const run = (x: unknown) => validateSubmission(x as SubmissionInput, sheet)
      const codes = (over: Record<string, unknown>) => {
        const r = run({ ...good(), ...over })
        return r.ok ? [] : r.errors.map(e => e.code)
      }
      it('rejects non-object input without throwing', () => {
        for (const x of [null, 5, 'x', []]) {
          const r = run(x)
          expect(r.ok).toBe(false)
        }
      })
      it('caps email before the regex runs', () => {
        const t = performance.now()
        expect(codes({ email: 'a@' + '.'.repeat(50_000) + '@' })).toEqual(['email'])
        expect(performance.now() - t).toBeLessThan(250)
        expect(codes({ email: 'a'.repeat(300) + '@example.com' })).toEqual(['email'])
      })
      it('rejects control characters in email, strips them from name', () => {
        expect(codes({ email: 'a\u0000b@x.co' })).toEqual(['email'])
        const r = run({ ...good(), name: 'Pat\u0000 Smith' })
        expect(r.ok && r.value.name).toBe('Pat Smith')
      })
      it('treats non-record picks as empty', () => {
        const a = run({ ...good(), bowlPicks: [] })
        expect(a.ok).toBe(false)
        const b = run({ ...good(), bracket: null })
        expect(b).toMatchObject({ ok: false, errors: [{ code: 'bracket', slot: 'R1A' }] })
      })
      it('non-string pick values are invalid_pick', () => {
        const g = sheet.bowls[2]
        for (const v of [7, 0, { a: 1 }]) {
          expect(run({ ...good(), bowlPicks: { ...good().bowlPicks, [g.id]: v } })).toMatchObject({ ok: false, errors: [{ code: 'invalid_pick', gameId: g.id }] })
        }
      })
    })
  })
})

// ---- Changing picks before the lock ----

const team = (id: string): TeamSnap => ({ id, abbr: id, name: `Team ${id}`, rank: null, logo: null })
const threeBowls = (): Sheet => {
  const base = buildSheet(pool25, 'P', rows2025, 0)
  const bowls = [['g1', '10', '20'], ['g2', '30', '40'], ['g3', '50', '60']].map(([id, a, b], i) => ({
    ...base.bowls[i], id, home: team(a), away: team(b),
  }))
  return { ...base, bowls, version: sheetVersion(bowls, base.seeds) }
}

describe('beforeLock', () => {
  it('is true before the lock even with entries closed', () =>
    expect(beforeLock({ lock_at: '2026-12-20T18:00:00Z' }, 'open', new Date('2026-12-20T17:59:59Z'))).toBe(true))
  it('is false at the lock instant, with no lock time, and when the pool is not open', () => {
    expect(beforeLock({ lock_at: '2026-12-20T18:00:00Z' }, 'open', new Date('2026-12-20T18:00:00Z'))).toBe(false)
    expect(beforeLock({ lock_at: null }, 'open', new Date())).toBe(false)
    expect(beforeLock({ lock_at: '2026-12-20T18:00:00Z' }, 'completed', new Date('2026-12-01T00:00:00Z'))).toBe(false)
  })
})

describe('missingPicks', () => {
  const sheet = threeBowls()
  it('lists nothing for a complete entry', () =>
    expect(missingPicks(sheet, { g1: '10', g2: '40', g3: '50' })).toEqual([]))
  it('lists a game with no pick and a game whose pick is on a team that left, in sheet order', () =>
    expect(missingPicks(sheet, { g1: '99', g3: '50' }).map(g => g.id)).toEqual(['g1', 'g2']))
  it('ignores a pick for a game that is not on the sheet', () =>
    expect(missingPicks(sheet, { g1: '10', g2: '40', g3: '50', gone: '1' })).toEqual([]))
  it('skips a game that does not have both teams yet', () => {
    const tbd = { ...sheet, bowls: [{ ...sheet.bowls[0], away: null }, ...sheet.bowls.slice(1)] }
    expect(missingPicks(tbd, {}).map(g => g.id)).toEqual(['g2', 'g3'])
  })
})

describe('normalizeEmail', () => {
  it('trims and lower-cases', () => expect(normalizeEmail('  Pat@Example.COM ')).toBe('pat@example.com'))
  it('rejects junk', () => {
    for (const bad of ['', 'pat', 'pat@x', 'a b@x.co', 'pat@x.co\n', 'x'.repeat(250) + '@x.co', 42, null]) {
      expect(normalizeEmail(bad)).toBeNull()
    }
  })
})

describe('validateRepick', () => {
  const sheet = threeBowls()
  const saved = { g1: '99', g3: '50' } // owes g1 (team left) and g2 (no pick)
  it('accepts a pick for a game the entry owes', () =>
    expect(validateRepick({ picks: { g1: '20' }, version: sheet.version }, sheet, saved))
      .toEqual({ ok: true, picks: [{ gameId: 'g1', teamId: '20' }] }))
  it('accepts several at once', () =>
    expect(validateRepick({ picks: { g1: '10', g2: '30' }, version: sheet.version }, sheet, saved))
      .toMatchObject({ ok: true, picks: [{ gameId: 'g1', teamId: '10' }, { gameId: 'g2', teamId: '30' }] }))
  it('ignores the other keys of the request body', () =>
    expect(validateRepick({ slug: 's', token: 't', entryId: 'e', action: 'repick', picks: { g2: '40' }, version: sheet.version }, sheet, saved))
      .toEqual({ ok: true, picks: [{ gameId: 'g2', teamId: '40' }] }))
  it('refuses a game that already has a good pick', () =>
    expect(validateRepick({ picks: { g3: '60' }, version: sheet.version }, sheet, saved))
      .toMatchObject({ ok: false, errors: [{ code: 'invalid_pick', gameId: 'g3', message: 'That game already has your pick.' }] }))
  it('refuses a team that is not in the game, a playoff game, and an unknown game', () => {
    for (const picks of [{ g1: '30' }, { [sheet.playoff[0].id]: sheet.seeds[8].id }, { nope: '10' }]) {
      expect(validateRepick({ picks, version: sheet.version }, sheet, saved)).toMatchObject({ ok: false })
    }
  })
  it('refuses an empty or malformed request', () => {
    for (const input of [{ picks: {}, version: sheet.version }, { version: sheet.version }, { picks: ['g1'], version: sheet.version }]) {
      expect(validateRepick(input, sheet, saved)).toEqual({ ok: false, errors: [{ code: 'invalid_pick', gameId: '', message: 'Nothing to save.' }] })
    }
    for (const input of [null, 'x', { picks: { g1: 20 }, version: sheet.version }]) {
      expect(validateRepick(input, sheet, saved)).toMatchObject({ ok: false })
    }
  })
  it('reports a stale sheet before anything else, in the private link\'s words (nothing there is kept on the device)', () => {
    const r = validateRepick({ picks: { g3: '60' }, version: 'old' }, sheet, saved)
    expect(r).toEqual({ ok: false, errors: [{ code: 'stale_sheet', message: ENTRY_STALE_SHEET_MESSAGE }] })
    const submit = validateSubmission({ version: 'old' } as never, sheet)
    if (!r.ok && !submit.ok) expect(r.errors[0].message).not.toBe(submit.errors[0].message)
  })
})
