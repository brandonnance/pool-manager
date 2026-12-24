import { describe, it, expect } from 'vitest'
import { historyLines, type HistoryRow } from '../lines'

let n = 0
const row = (entity_table: string, action: HistoryRow['action'], before: object[] | null, after: object[] | null, over: Partial<HistoryRow> = {}): HistoryRow => ({
  id: `h${++n}`, created_at: '2026-12-17T18:00:00Z', actor_user_id: 'u-drew', actor_name: 'Drew Goodman', action, entity_table,
  org_name: 'Drewsbracket', org_id: 'o1', pool_id: 'p1', pool_name: 'Test Pool', row_count: (after ?? before ?? []).length,
  before: before as HistoryRow['before'], after: after as HistoryRow['after'], ...over,
})
const changed = (table: string, before: object, after: object, over?: Partial<HistoryRow>) => row(table, 'update', [before], [{ ...before, ...after }], over)
const said = (...rows: HistoryRow[]) => historyLines(rows).map((l) => l.text)
const square = (name: string | null, verified = false, at = [0, 0]) => ({ participant_name: name, verified, row_index: at[0], col_index: at[1] })

describe('what each change is called', () => {
  it.each<[string, HistoryRow, string]>([
    ['a new pool', row('pools', 'insert', null, [{ name: 'Test Pool', status: 'draft', type: 'squares' }]), 'created this pool'],
    ['a deleted pool', row('pools', 'delete', [{ name: 'Test Pool', status: 'open', type: 'squares' }], null), 'deleted this pool'],
    ['archived', changed('pools', { archived_at: null, type: 'squares' }, { archived_at: '2026-12-17' }), 'archived this pool'],
    ['unarchived', changed('pools', { archived_at: '2026-12-17', type: 'squares' }, { archived_at: null }), 'took this pool out of the archive'],
    ['finished', changed('pools', { status: 'open', type: 'bowl_buster' }, { status: 'completed' }), 'finished this pool'],
    ['opened', changed('pools', { status: 'draft', type: 'nfl_desperation' }, { status: 'open' }), 'opened this pool'],
    ['renamed', changed('pools', { name: 'Old name', type: 'squares' }, { name: 'Test Pool' }), 'renamed this pool from "Old name" to "Test Pool"'],
    ['moved', changed('pools', { org_id: 'o0', type: 'squares' }, { org_id: 'o1' }), 'moved this pool to Drewsbracket'],

    ['a new organization', row('organizations', 'insert', null, [{ name: 'Drewsbracket' }], { pool_id: null, pool_name: null }), 'created this organization'],
    ['an organization admin', row('org_memberships', 'insert', null, [{ role: 'admin', user_name: 'Pat Jones' }], { pool_id: null, pool_name: null }), 'made Pat Jones an organization admin'],
    ['an admin no longer', changed('org_memberships', { role: 'admin', user_name: 'Pat Jones' }, { role: 'member' }), 'took Pat Jones off the organization admins'],
    ['out of the organization', row('org_memberships', 'delete', [{ role: 'member', user_name: 'Pat Jones' }], null), 'removed Pat Jones from the organization'],

    ['a commissioner added', row('pool_memberships', 'insert', null, [{ role: 'commissioner', status: 'approved', user_name: 'Pat Jones' }]), 'made Pat Jones a commissioner'],
    ['a commissioner approved', changed('pool_memberships', { role: 'member', status: 'pending', user_name: 'Pat Jones' }, { role: 'commissioner', status: 'approved' }), 'made Pat Jones a commissioner'],
    ['a commissioner removed', row('pool_memberships', 'delete', [{ role: 'commissioner', status: 'approved', user_name: 'Pat Jones' }], null), 'removed Pat Jones as a commissioner'],
    ['a request turned down', row('pool_memberships', 'delete', [{ role: 'member', status: 'pending', user_name: 'Pat Jones' }], null), 'turned down Pat Jones'],
    ['a player approved', changed('pool_memberships', { role: 'member', status: 'pending', user_name: 'Pat Jones' }, { status: 'approved' }), 'approved Pat Jones'],
    ['someone asking for themselves', row('pool_memberships', 'insert', null, [{ role: 'member', status: 'pending', user_name: 'Drew Goodman' }]), 'asked to join'],
    ['an invite link', row('join_links', 'insert', null, [{ max_uses: 1, expires_at: null }]), 'made an invite link'],
    ['an invite link off', row('join_links', 'delete', [{ max_uses: 1, expires_at: null }], null), 'turned off an invite link'],

    ['an account off', changed('profiles', { display_name: 'Pat Jones', deactivated_at: null }, { deactivated_at: '2026-12-17' }), 'deactivated Pat Jones\'s account'],
    ['an account on', changed('profiles', { display_name: 'Pat Jones', deactivated_at: '2026-12-17' }, { deactivated_at: null }), 'turned Pat Jones\'s account back on'],
    ['an account deleted', row('profiles', 'delete', [{ display_name: 'Pat Jones', deactivated_at: null, is_super_admin: false }], null), 'deleted Pat Jones\'s account'],
    ['an account with no name deleted', row('profiles', 'delete', [{ display_name: null, deactivated_at: null }], null), 'deleted an account with no name'],
    ['a pool type', changed('site_settings', { key: 'enabled_pool_types', value: { golf: false, squares: true } }, { value: { golf: true, squares: true } }), 'turned on Golf for new pools'],

    ['numbers', changed('sq_pools', { numbers_locked: false }, { numbers_locked: true }), 'locked the numbers'],
    ['reverse scoring', changed('sq_pools', { reverse_scoring: true }, { reverse_scoring: false }), 'turned off reverse scoring'],
    ['when winners are picked', changed('sq_pools', { scoring_mode: 'quarter', win_moments: ['q1', 'halftime', 'q3', 'final'] }, { win_moments: ['halftime', 'final'] }), 'set when winners are picked: halftime and the final'],
    ['every score as well', changed('sq_pools', { scoring_mode: 'quarter', win_moments: ['final'] }, { scoring_mode: 'score_change' }), 'set when winners are picked: every score and the final'],
    ['the public address', changed('sq_pools', { public_slug: 'a' }, { public_slug: 'b' }), 'changed the public address'],
    ['a typed score', changed('sq_games', { home_team: 'Chiefs', away_team: 'Bills', home_score: 0, away_score: 0 }, { home_score: 24, away_score: 17 }), 'changed the score of Bills at Chiefs to 17–24'],
    ['a typed final', changed('sq_games', { home_team: 'Chiefs', away_team: 'Bills', status: 'in_progress', home_score: 0, away_score: 0 }, { status: 'final', home_score: 24, away_score: 17 }), 'marked Bills at Chiefs final, 17–24'],
    ['a game reopened', changed('sq_games', { home_team: 'Chiefs', away_team: 'Bills', status: 'final' }, { status: 'in_progress' }), 'reopened Bills at Chiefs'],
    ['a game left out', changed('sq_games', { game_name: 'Cotton Bowl', home_team: 'TBD', away_team: 'TBD', included: true }, { included: false }), 'left out Cotton Bowl'],
    ['teams named', changed('sq_games', { game_name: 'Wild Card 1', home_team: null, away_team: null }, { home_team: 'Chiefs', away_team: 'Bills' }), 'set the teams of Wild Card 1: Bills at Chiefs'],
    ['games loaded', row('sq_games', 'insert', null, [{ game_name: 'A' }, { game_name: 'B' }]), 'added 2 games'],

    ['entries opened', changed('bowl_pools', { entries_open: false }, { entries_open: true }), 'opened entries'],
    ['entries closed', changed('bowl_pools', { entries_open: true }, { entries_open: false }), 'closed entries'],
    ['edits off', changed('bowl_pools', { allow_edits: true }, { allow_edits: false }), 'stopped people editing their picks'],
    ['seeds confirmed', changed('bowl_pools', { seeds_confirmed: false, playoff_seeds: {} }, { seeds_confirmed: true }), 'confirmed the playoff seeds'],
    ['a voided game', changed('bowl_games', { name: 'Celebration Bowl', voided: false }, { voided: true, void_reason: 'Weather' }), 'voided Celebration Bowl'],
    ['a dropped game', changed('bowl_games', { name: 'Celebration Bowl', included: true }, { included: false }), 'dropped Celebration Bowl'],
    ['matched by hand', changed('bowl_games', { name: 'Semifinal', espn_event_id: null }, { espn_event_id: '4' }), 'matched Semifinal to an ESPN game'],
    ['new teams', changed('bowl_games', { name: 'Cotton Bowl', home_team: { name: 'Ohio St' }, away_team: { name: 'Texas' } }, { home_team: { name: 'Iowa' } }), 'changed the teams of Cotton Bowl to Texas at Iowa'],
    ['a verified entry', changed('bowl_entries', { verified: false, entry_name: 'Bonderman' }, { verified: true }), 'marked 1 entry verified: Bonderman'],
    ['an entry removed', row('bowl_entries', 'delete', [{ verified: false, entry_name: 'Bonderman' }], null), 'removed 1 entry: Bonderman'],
    ['a name fixed', changed('bowl_entrants', { name: 'Pta', email: 'p@example.com' }, { name: 'Pat' }), 'renamed Pta to Pat'],
    ['an email fixed', changed('bowl_entrants', { name: 'Pat', email: 'p@example.com', confirmation_sent_at: 'x' }, { email: 'pat@example.com', confirmation_sent_at: null }), 'fixed the email address of Pat'],
    ['a link turned off', changed('bowl_entrants', { name: 'Pat', active: true }, { active: false }), 'turned off 1 private link: Pat'],
    ['a link emailed again', changed('bowl_entrants', { name: 'Pat', confirmation_sent_at: 'a' }, { confirmation_sent_at: 'b' }), 'emailed 1 private link again: Pat'],

    ['joining closed', changed('nd_pools', { self_join_enabled: true }, { self_join_enabled: false }), 'stopped new people joining'],
    ['players turned off', changed('nd_entries', { display_name: 'Sam', email: 's@example.com', active: true }, { active: false }), 'turned off 1 private link: Sam'],
    ['a player removed', row('nd_entries', 'delete', [{ display_name: 'Sam', email: 's@example.com' }], null), 'removed 1 person: Sam'],
  ])('%s', (_, r, text) => expect(said(r)).toEqual([text]))

  it('names on the grid: put on, taken off, changed, verified', () => {
    expect(said(row('sq_squares', 'insert', null, [square('Pat', true), square('Pat', true), square('Sam')]))).toEqual(['filled 3 squares: Pat and Sam'])
    expect(said(row('sq_squares', 'update', [square('Pat')], [square(null)]))).toEqual(['emptied 1 square: Pat'])
    expect(said(row('sq_squares', 'update', [square('Pat'), square('Pat')], [square('Sam'), square('Sam')]))).toEqual(['changed 2 squares from Pat to Sam'])
    expect(said(row('sq_squares', 'update', [square('Pat'), square('Pat')], [square('Pat', true), square('Pat', true)]))).toEqual(['marked 2 squares verified: Pat'])
    expect(said(row('sq_squares', 'update', [square('Pat', true)], [square('Pat', false)]))).toEqual(['marked 1 square not verified: Pat'])
  })

  it('a long list of names ends in a count, and the count is the real one past the hundred kept', () => {
    const people = ['Ann', 'Bob', 'Cy', 'Di', 'Ed'].map((p) => square(p))
    expect(said(row('sq_squares', 'insert', null, people))).toEqual(['filled 5 squares: Ann, Bob, Cy and 2 more'])
    expect(said(row('nd_entries', 'insert', null, Array.from({ length: 100 }, (_, i) => ({ email: `p${i}@example.com`, display_name: null })), { row_count: 140 }))).toEqual(['added 140 people'])
  })

  it('never puts an email address in the line, only under it', () => {
    const [line] = historyLines([row('nd_entries', 'insert', null, [{ email: 'new@example.com', display_name: null, active: true }], { actor_name: 'drew@example.com' })])
    expect([line.who, line.text]).toEqual(['drew', 'added 1 person'])
    expect(line.details).toEqual([{ item: 'new@example.com', field: null, from: null, to: null }])
  })
})

describe('what is left out', () => {
  it('an empty grid being made, and a change with no words for it', () => {
    expect(said(row('sq_squares', 'insert', null, [square(null), square(null)]))).toEqual([])
    expect(said(changed('some_new_table', { a: 1 }, { a: 2 }))).toEqual([])
  })

  it('a golf pool the clock opened or locked while someone was looking', () => {
    expect(said(changed('pools', { status: 'open', type: 'golf' }, { status: 'locked' }))).toEqual([])
    expect(said(changed('pools', { status: 'locked', type: 'golf' }, { status: 'completed' }))).toEqual(['finished this pool'])
  })
})

describe('old and new values', () => {
  it('lists each thing that changed, in words', () => {
    const [line] = historyLines([changed('sq_games', { home_team: 'Chiefs', away_team: 'Bills', status: 'in_progress', home_score: null, away_score: 3 }, { status: 'final', home_score: 24 })])
    expect(line.details).toEqual([
      { item: 'Bills at Chiefs', field: 'Game', from: 'In progress', to: 'Final' },
      { item: 'Bills at Chiefs', field: 'Chiefs', from: 'None', to: '24' },
    ])
  })

  it('says which square', () => {
    const [line] = historyLines([row('sq_squares', 'update', [square('Pat', false, [2, 4])], [square('Pat', true, [2, 4])])])
    expect(line.details).toEqual([{ item: 'Pat, row 3, column 5', field: 'Verified', from: 'No', to: 'Yes' }])
  })

  it('shows both addresses when one was fixed', () => {
    const [line] = historyLines([changed('bowl_entrants', { name: 'Pat', email: 'p@example.com', confirmation_sent_at: 'x' }, { email: 'pat@example.com', confirmation_sent_at: null })])
    expect(line.details).toEqual([{ item: 'Pat', field: 'Email', from: 'p@example.com', to: 'pat@example.com' }])
  })

  it('gives the reason a game was voided', () => {
    const [line] = historyLines([changed('bowl_games', { name: 'Celebration Bowl', voided: false, void_reason: null }, { voided: true, void_reason: 'Weather' })])
    expect(line.details).toEqual([{ item: 'Celebration Bowl', field: 'Reason', from: null, to: 'Weather' }])
  })
})

describe('one line for one thing done', () => {
  const at = (minute: number, r: HistoryRow): HistoryRow => ({ ...r, created_at: `2026-12-17T18:${String(minute).padStart(2, '0')}:00Z` })
  const verify = (name: string, over?: Partial<HistoryRow>) => changed('bowl_entries', { verified: false, entry_name: name }, { verified: true }, over)

  it('a run of the same box ticked is one line, at the last tick', () => {
    const lines = historyLines([at(9, verify('Cy')), at(5, verify('Bob')), at(1, verify('Ann'))])
    expect(lines.map((l) => l.text)).toEqual(['marked 3 entries verified: Cy, Bob and Ann'])
    expect(lines[0].at).toBe('2026-12-17T18:09:00Z')
    expect(lines[0].details).toHaveLength(3)
  })

  it('not across people, pools, a long gap, or the opposite change', () => {
    expect(said(at(9, verify('Cy')), at(8, verify('Bob', { actor_user_id: 'u-derek', actor_name: 'Derek' })))).toHaveLength(2)
    expect(said(at(9, verify('Cy')), at(8, verify('Bob', { pool_id: 'p2' })))).toHaveLength(2)
    expect(said(at(40, verify('Cy')), at(8, verify('Bob')))).toHaveLength(2)
    expect(said(at(9, verify('Cy')), at(8, changed('bowl_entries', { verified: true, entry_name: 'Bob' }, { verified: false })))).toHaveLength(2)
  })

  it('a deleted pool takes its clean-up with it, and lists what went', () => {
    const lines = historyLines([
      at(9, row('pools', 'delete', [{ name: 'Test Pool', type: 'squares' }], null)),
      at(9, row('pool_memberships', 'delete', [{ role: 'commissioner', status: 'approved', user_name: 'Pat' }], null)),
      at(9, row('sq_squares', 'delete', [square('Ann'), square('Bob')], null, { row_count: 71 })),
      at(9, row('sq_games', 'delete', [{ game_name: 'A' }], null)),
      at(8, row('pool_memberships', 'delete', [{ role: 'commissioner', status: 'approved', user_name: 'Sam' }], null, { pool_id: 'p2', pool_name: 'Other' })),
    ])
    expect(lines.map((l) => l.text)).toEqual(['deleted this pool', 'removed Sam as a commissioner'])
    expect(lines[0].details).toEqual([
      { item: 'Deleted with it', field: 'People who ran it', from: null, to: '1' },
      { item: 'Deleted with it', field: 'Squares', from: null, to: '71' },
      { item: 'Deleted with it', field: 'Games', from: null, to: '1' },
    ])
  })

  it('a deleted organization takes its pools with it', () => {
    const lines = historyLines([
      at(9, row('organizations', 'delete', [{ name: 'Drewsbracket' }], null, { pool_id: null, pool_name: null })),
      at(9, row('pools', 'delete', [{ name: 'Test Pool', type: 'squares' }], null)),
      at(9, row('sq_squares', 'delete', [square('Ann')], null)),
    ])
    expect(lines.map((l) => l.text)).toEqual(['deleted this organization'])
    expect(lines[0].details).toContainEqual({ item: 'Deleted with it', field: 'Pool', from: null, to: 'Test Pool' })
  })

  it('a new squares pool starts with its games: not a second line', () => {
    expect(said(at(9, row('sq_games', 'insert', null, [{ game_name: 'A' }])), at(9, row('pools', 'insert', null, [{ name: 'Test Pool', type: 'squares' }])))).toEqual(['created this pool'])
  })
})

describe('where it happened', () => {
  it('the pool, else the organization, else the whole site', () => {
    const place = (over: Partial<HistoryRow>) => {
      const [l] = historyLines([row('pools', 'insert', null, [{ name: 'X', type: 'squares' }], over)])
      return [l.place, l.poolId]
    }
    expect(place({})).toEqual(['Test Pool', 'p1'])
    expect(place({ pool_id: null, pool_name: null })).toEqual(['Drewsbracket', null])
    expect(place({ pool_id: null, pool_name: null, org_name: null })).toEqual(['Whole site', null])
  })
})
