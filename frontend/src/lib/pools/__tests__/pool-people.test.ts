import { describe, expect, it } from 'vitest'
import { playersNeedNoAccount, poolPeople, type PeopleRows } from '../pool-people'

const NOW = new Date('2026-12-17T12:00:00Z')
const row = (id: string, over = {}) => ({ id: `m-${id}`, user_id: id, role: 'commissioner', status: 'approved', created_at: '2026-12-01T00:00:00Z', ...over })
const rows = (over: Partial<PeopleRows> = {}): PeopleRows => ({
  memberships: [row('brandon'), row('ruth'), row('kim', { status: 'pending', role: 'member' }), row('lee', { role: 'member' })],
  orgMembers: [{ user_id: 'brandon', role: 'admin' }, { user_id: 'drew', role: 'admin' }, { user_id: 'ruth', role: 'member' }, { user_id: 'lee', role: 'member' }, { user_id: 'pat', role: 'member' }],
  profiles: [['brandon', 'Brandon', true], ['drew', 'Drew', false], ['ruth', 'Ruth', false], ['kim', 'Kim', false], ['lee', 'Lee', false], ['pat', null, false]]
    .map(([id, display_name, is_super_admin]) => ({ id, display_name, is_super_admin })) as PeopleRows['profiles'],
  invites: [],
  ...over,
})
const DREW = { id: 'drew', isOrgAdmin: true, isSuperAdmin: false }

describe('poolPeople: who runs the pool', () => {
  it('lists the commissioners and the organization admins, the viewer first', () => {
    expect(poolPeople(rows(), DREW, NOW).run.map((p) => [p.name, p.you, p.orgAdmin])).toEqual([
      ['Drew', true, true], ['Brandon', false, true], ['Ruth', false, false],
    ])
  })
  it('lets an organization admin remove a commissioner, never another organization admin', () => {
    expect(poolPeople(rows(), DREW, NOW).run.filter((p) => p.canRemove).map((p) => p.name)).toEqual(['Ruth'])
  })
  it('lets only a super admin remove a super admin', () => {
    const r = rows({ orgMembers: [{ user_id: 'drew', role: 'admin' }] })
    expect(poolPeople(r, DREW, NOW).run.find((p) => p.name === 'Brandon')).toMatchObject({ orgAdmin: false, canRemove: false })
    expect(poolPeople(r, { ...DREW, isSuperAdmin: true }, NOW).run.find((p) => p.name === 'Brandon')?.canRemove).toBe(true)
  })
  it('gives a plain commissioner the list and nothing to change', () => {
    const p = poolPeople(rows({ invites: [{ id: 'i', token: 't', expires_at: null, max_uses: null, uses: 0 }] }), { id: 'ruth', isOrgAdmin: false, isSuperAdmin: false }, NOW)
    expect(p.run).toHaveLength(3)
    expect(p.run.some((x) => x.canRemove)).toBe(false)
    expect(p).toMatchObject({ canChange: false, asked: [], canAdd: [], invites: [] })
  })
})

describe('poolPeople: who can be added', () => {
  it('names who asked', () => {
    expect(poolPeople(rows(), DREW, NOW).asked).toEqual([{ membershipId: 'm-kim', name: 'Kim' }])
  })
  it('a pending row marked commissioner is still only asking', () => {
    const p = poolPeople(rows({ memberships: [row('kim', { status: 'pending' })] }), DREW, NOW)
    expect(p.asked).toHaveLength(1)
    expect(p.run.map((x) => x.name)).not.toContain('Kim')
  })
  it('offers people in the organization and plain members of the pool, not those who run it or asked', () => {
    expect(poolPeople(rows(), DREW, NOW).canAdd).toEqual([
      { userId: 'lee', name: 'Lee', membershipId: 'm-lee' },
      { userId: 'pat', name: 'No name given', membershipId: null },
    ])
  })
  it('keeps only invites that still work', () => {
    const invite = (id: string, over = {}) => ({ id, token: id, expires_at: '2026-12-20T00:00:00Z', max_uses: 1, uses: 0, ...over })
    const p = poolPeople(rows({ invites: [invite('ok'), invite('old', { expires_at: '2026-12-17T11:59:00Z' }), invite('used', { uses: 1 }), invite('open', { expires_at: null, max_uses: null, uses: null })] }), DREW, NOW)
    expect(p.invites.map((i) => i.id)).toEqual(['ok', 'open'])
  })
})

it('players of squares, Bowl Buster and Desperation need no account', () => {
  expect(['squares', 'bowl_buster', 'nfl_desperation', 'march_madness', 'golf'].map(playersNeedNoAccount)).toEqual([true, true, true, false, false])
})
