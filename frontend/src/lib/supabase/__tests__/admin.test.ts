import { describe, it, expect, vi, afterEach } from 'vitest'
import { liveFetch } from '../admin'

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
