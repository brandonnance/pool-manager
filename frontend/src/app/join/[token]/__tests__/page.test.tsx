import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import JoinPage, { generateMetadata } from '../page'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

let user: { id: string } | null
let type: string | null
let valid: boolean
const readType = vi.fn()
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) }))
vi.mock('@/lib/supabase/anon', () => ({
  createAnonClient: () => ({
    rpc: async () => ({ data: valid ? { valid, pool_id: 'p1', pool_name: 'Office Pool', org_name: 'Nance Pools' } : { valid, error: 'Join link has expired' }, error: null }),
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ eq: (_: string, id: string) => ({ maybeSingle: async () => { readType(id); return { data: type && { type }, error: null } } }) }) }) }),
}))

const props = { params: Promise.resolve({ token: 'tok' }) }
const show = async () => render(await JoinPage(props))

beforeEach(() => { user = { id: 'u1' }; type = 'squares'; valid = true; readType.mockClear() })

describe('an invite to a pool whose players have no accounts', () => {
  it('says it is to help run the pool, and that it is not for playing', async () => {
    await show()
    expect(screen.getByText("You're invited to help run")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ask to help run it' })).toBeInTheDocument()
    expect(screen.getByText(/To play, use the pool's own link/)).toBeInTheDocument()
  })
  it('says so to someone signed out, and in the preview', async () => {
    user = null
    await show()
    expect(screen.getByText("You're invited to help run")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/signup?next=%2Fjoin%2Ftok')
    expect((await generateMetadata(props)).openGraph?.title).toBe("You're invited to help run Office Pool")
  })
})

it('an invite to a pool people join with an account reads as before', async () => {
  type = 'golf'
  await show()
  expect(screen.getByText("You're invited to")).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Request to Join' })).toBeInTheDocument()
  expect((await generateMetadata(props)).openGraph?.title).toBe("You're invited to Office Pool")
})

it('a dead link says why and looks nothing up', async () => {
  valid = false
  await show()
  expect(screen.getByText(/Join link has expired/)).toBeInTheDocument()
  expect(readType).not.toHaveBeenCalled()
})
