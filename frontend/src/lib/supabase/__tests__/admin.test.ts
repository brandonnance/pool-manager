import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { createAdminClient, liveFetch } from '../admin'

describe('liveFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('always sends a signal, so Next.js never replays an earlier read from the same render', async () => {
    const spy = vi.fn(async () => new Response('[]'))
    vi.stubGlobal('fetch', spy)

    await liveFetch('https://db.example/rest/v1/nd_games?week_number=eq.3', { method: 'GET', headers: { apikey: 'k' } })
    await liveFetch('https://db.example/rest/v1/nd_games?week_number=eq.3')

    expect(spy).toHaveBeenCalledTimes(2)
    for (const [, init] of spy.mock.calls as unknown as Array<[string, RequestInit]>) {
      expect(init.signal).toBeInstanceOf(AbortSignal)
    }
    const [, first] = spy.mock.calls[0] as unknown as [string, RequestInit]
    expect(first.method).toBe('GET')
    expect(first.headers).toEqual({ apikey: 'k' })
  })

  it("keeps the caller's own signal", async () => {
    const spy = vi.fn(async () => new Response('[]'))
    vi.stubGlobal('fetch', spy)
    const controller = new AbortController()

    await liveFetch('https://db.example/rest/v1/nd_games', { signal: controller.signal })

    const [, init] = spy.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.signal).toBe(controller.signal)
  })
})

describe('createAdminClient', () => {
  const sent = vi.fn<(...args: unknown[]) => Promise<Response>>(async () => new Response('[]', { headers: { 'content-type': 'application/json' } }))
  const header = () => new Headers((sent.mock.calls[0][1] as RequestInit).headers).get('x-acting-user')

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key')
    vi.stubGlobal('fetch', sent)
    sent.mockClear()
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('says who it is acting for, so the change history can name them', async () => {
    await createAdminClient({ actor: 'user-1' }).from('bowl_entries').update({ verified: true }).eq('id', 'e1')
    expect(header()).toBe('user-1')
  })

  it('names nobody by default: a score from ESPN or a player on a private link is not a person signed in', async () => {
    await createAdminClient().from('nd_entries').update({ display_name: 'Pat' }).eq('id', 'e1')
    expect(header()).toBeNull()
  })
})
