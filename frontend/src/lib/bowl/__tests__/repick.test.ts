import { describe, it, expect } from 'vitest'
import { noticeTargets, owedPicks, reopenedGameIds, type Owed } from '../repick'
import { rows2025 } from './helpers'
import type { BowlGameRow } from '../sync'

const team = (id: string, name: string) => ({ id, abbr: id.toUpperCase(), name, rank: null, logo: null })
const bowl = rows2025.find(r => r.round === 'bowl')!
const game = (over: Partial<BowlGameRow>): BowlGameRow => ({
  ...bowl, id: 'g1', name: 'Pop-Tarts Bowl', away_team: team('10', 'Iowa State'), home_team: team('20', 'Miami'),
  included: true, voided: false, reopened_at: '2026-12-08T12:00:00Z', ...over,
}) as BowlGameRow

const g1 = game({})
const g2 = game({ id: 'g2', name: 'Never Reopened', reopened_at: null })
const g3 = game({ id: 'g3', name: 'Dropped', included: false })
const entries = [
  { id: 'e1', entrant_id: 'en-1', entry_name: 'One' },
  { id: 'e2', entrant_id: 'en-2', entry_name: 'Two' },
  { id: 'e3', entrant_id: 'en-3', entry_name: 'Three' },
]
const picks = [{ entry_id: 'e1', game_id: 'g1', team_id: '10' }, { entry_id: 'e2', game_id: 'g1', team_id: '99' }]

describe('reopenedGameIds', () => {
  it('lists only included, non-voided bowls with both teams and reopened_at set', () => {
    expect(reopenedGameIds([g1, g2, g3])).toEqual(['g1'])
    expect(reopenedGameIds([game({ voided: true })])).toEqual([])
    expect(reopenedGameIds([game({ home_team: null })])).toEqual([])
    expect(reopenedGameIds([game({ round: 'qf' })])).toEqual([])
  })
})

describe('owedPicks', () => {
  it('owes exactly the entries with no pick on either current team, away first in the label', () => {
    expect(owedPicks({ games: [g1, g2, g3], entries, picks })).toEqual([
      { entrantId: 'en-2', entryId: 'e2', entryName: 'Two', gameId: 'g1', gameLabel: 'Pop-Tarts Bowl: Iowa State vs Miami', reopenedAt: '2026-12-08T12:00:00Z' },
      { entrantId: 'en-3', entryId: 'e3', entryName: 'Three', gameId: 'g1', gameLabel: 'Pop-Tarts Bowl: Iowa State vs Miami', reopenedAt: '2026-12-08T12:00:00Z' },
    ])
  })
  it('a voided game, or one with a TBD side, owes nothing', () => {
    expect(owedPicks({ games: [game({ voided: true })], entries, picks })).toEqual([])
    expect(owedPicks({ games: [game({ away_team: null })], entries, picks })).toEqual([])
  })
  it('is sorted by entrant, entry, then game', () => {
    const ga = game({ id: 'ga', name: 'A' })
    const gb = game({ id: 'gb', name: 'B' })
    const out = owedPicks({ games: [gb, ga], entries: [entries[1], entries[0]], picks: [] })
    expect(out.map(o => `${o.entrantId}/${o.entryId}/${o.gameId}`)).toEqual(['en-1/e1/ga', 'en-1/e1/gb', 'en-2/e2/ga', 'en-2/e2/gb'])
  })
})

describe('noticeTargets', () => {
  const owed = (entrantId: string, reopenedAt = '2026-12-08T12:00:00Z', gameId = 'g1'): Owed =>
    ({ entrantId, entryId: `e-${entrantId}`, entryName: 'x', gameId, gameLabel: 'G', reopenedAt })
  const person = (id: string, over: Record<string, unknown> = {}) =>
    ({ id, active: true, confirmation_sent_at: '2026-12-01T00:00:00Z', repick_notice_sent_at: null, ...over })

  it('leaves a disabled person out of both lists', () => {
    const r = noticeTargets({ owed: [owed('a')], entrants: [person('a', { active: false })], mode: 'all' })
    expect(r).toEqual({ send: [], skipped: [] })
  })
  it('skips, in both modes, a person whose confirmation never went out', () => {
    for (const mode of ['new', 'all'] as const) {
      const r = noticeTargets({ owed: [owed('a')], entrants: [person('a', { confirmation_sent_at: null })], mode })
      expect(r).toEqual({ send: [], skipped: ['a'] })
    }
  })
  it('leaves out someone with no owed pick', () => {
    expect(noticeTargets({ owed: [owed('a')], entrants: [person('a'), person('b')], mode: 'all' }).send).toEqual(['a'])
  })
  it('mode new: stamped after the reopen is left out, before it is included', () => {
    const entrants = [person('a', { repick_notice_sent_at: '2026-12-08T13:00:00Z' }), person('b', { repick_notice_sent_at: '2026-12-08T11:00:00Z' }), person('c')]
    const r = noticeTargets({ owed: [owed('a'), owed('b'), owed('c')], entrants, mode: 'new' })
    expect(r.send).toEqual(['b', 'c'])
  })
  it('mode new: a later reopen makes the first person due again', () => {
    const entrants = [person('a', { repick_notice_sent_at: '2026-12-08T13:00:00Z' })]
    const r = noticeTargets({ owed: [owed('a'), owed('a', '2026-12-09T00:00:00Z', 'g2')], entrants, mode: 'new' })
    expect(r.send).toEqual(['a'])
  })
  it('mode all includes both', () => {
    const entrants = [person('a', { repick_notice_sent_at: '2026-12-08T13:00:00Z' }), person('b')]
    expect(noticeTargets({ owed: [owed('a'), owed('b')], entrants, mode: 'all' }).send).toEqual(['a', 'b'])
  })
  it('gives the same order for the same input', () => {
    const args = { owed: [owed('c'), owed('a'), owed('b')], entrants: [person('b'), person('c'), person('a')], mode: 'all' as const }
    expect(noticeTargets(args).send).toEqual(['a', 'b', 'c'])
    expect(noticeTargets(args)).toEqual(noticeTargets(args))
  })
})
