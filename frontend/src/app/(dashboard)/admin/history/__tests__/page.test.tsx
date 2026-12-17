import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const { getHistory, me } = vi.hoisted(() => ({ getHistory: vi.fn(), me: { user: null as { id: string } | null, profile: null as object | null } }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new Error(`redirect ${to}`) },
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/lib/data/history', () => ({ getHistory }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const b = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: me.profile }) }
    return { auth: { getUser: async () => ({ data: { user: me.user } }) }, from: () => b }
  },
}))

import HistoryPage from '../page'

const open = async (query: Record<string, string> = {}) => HistoryPage({ searchParams: Promise.resolve(query) })
const POOL = '11111111-1111-4111-8111-111111111111'
const empty = { lines: [], pools: [], people: [], page: 1, more: false }

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  getHistory.mockReset().mockResolvedValue(empty)
  me.user = { id: 'me' }
  me.profile = { is_super_admin: true }
})

describe('/admin/history', () => {
  it.each([
    ['signed out', null, null, '/login'],
    ['a commissioner', { id: 'drew' }, { is_super_admin: false }, '/dashboard'],
    ['an account whose profile cannot be read', { id: 'drew' }, null, '/dashboard'],
  ])('sends %s away before anything is read', async (_, user, profile, to) => {
    Object.assign(me, { user, profile })
    await expect(open()).rejects.toThrow(`redirect ${to}`)
    expect(getHistory).not.toHaveBeenCalled()
  })

  it('reads the pool, person and page asked for, and ignores an address that makes no sense', async () => {
    await open({ pool: POOL, page: '3' })
    expect(getHistory).toHaveBeenLastCalledWith({ poolId: POOL, personId: undefined, page: 3 })
    await open({ pool: "x' or 1=1", person: 'nobody', page: '-4' })
    expect(getHistory).toHaveBeenLastCalledWith({ poolId: undefined, personId: undefined, page: 1 })
  })

  it('says so when there is nothing yet, and when it cannot be read', async () => {
    const { unmount } = render(await open())
    expect(screen.getByText('No changes yet. They show up here from now on.')).toBeInTheDocument()
    unmount()
    getHistory.mockRejectedValue(new Error('down'))
    render(await open())
    expect(screen.getByText('The changes could not be read just now. Reload the page to try again.')).toBeInTheDocument()
  })

  it('keeps the choices when going to older changes', async () => {
    getHistory.mockResolvedValue({ ...empty, more: true })
    render(await open({ pool: POOL }))
    expect(screen.getByRole('link', { name: 'Older changes' })).toHaveAttribute('href', `/admin/history?pool=${POOL}&page=2`)
    expect(screen.queryByRole('link', { name: 'Newer changes' })).toBeNull()
  })
})
