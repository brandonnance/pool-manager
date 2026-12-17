import { describe, expect, it } from 'vitest'
import { moveTargets, type MoveRows } from '../move-pool'

const rows = (over: Partial<MoveRows> = {}): MoveRows => ({
  orgs: [{ id: 'drews', name: 'Drewsbracket' }, { id: 'curlee', name: 'Curlee Org' }, { id: 'test', name: 'A Test Org' }],
  admins: [
    { org_id: 'drews', user_id: 'me' }, { org_id: 'drews', user_id: 'drew' },
    { org_id: 'curlee', user_id: 'me' }, { org_id: 'curlee', user_id: 'derek' },
    { org_id: 'test', user_id: 'me' },
  ],
  commissioners: ['me'],
  names: { me: 'Brandon', drew: 'Drew', derek: 'Derek' },
  ...over,
})
const to = (r: MoveRows, id: string) => moveTargets(r, 'drews', 'me').find((t) => t.id === id)!

describe('where a pool can move, and who then runs it', () => {
  it('lists the other organizations by name, never the one it is in', () => {
    expect(moveTargets(rows(), 'drews', 'me').map((t) => t.name)).toEqual(['A Test Org', 'Curlee Org'])
  })

  it('an admin of the old organization who is not on the list stops running it; the new admins start', () => {
    expect(to(rows(), 'curlee')).toEqual({ id: 'curlee', name: 'Curlee Org', starts: ['Derek'], stops: [{ userId: 'drew', name: 'Drew' }] })
    expect(to(rows(), 'test')).toMatchObject({ starts: [], stops: [{ name: 'Drew' }] })
  })

  it('a commissioner on the list keeps running it wherever it goes', () => {
    expect(to(rows({ commissioners: ['me', 'drew', 'derek'] }), 'curlee')).toMatchObject({ starts: [], stops: [] })
  })

  it('an admin of both organizations neither starts nor stops', () => {
    const both = rows()
    both.admins.push({ org_id: 'curlee', user_id: 'drew' })
    expect(to(both, 'curlee')).toMatchObject({ starts: ['Derek'], stops: [] })
  })

  it('never lists the super admin, who runs every pool anyway', () => {
    expect(to(rows({ commissioners: [], admins: [{ org_id: 'drews', user_id: 'me' }] }), 'curlee')).toMatchObject({ starts: [], stops: [] })
  })

  it('someone who gave no name is still listed', () => {
    expect(to(rows({ names: {} }), 'curlee')).toMatchObject({ starts: ['No name given'], stops: [{ userId: 'drew', name: 'No name given' }] })
  })
})
