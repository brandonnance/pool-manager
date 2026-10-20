import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetchWithRetry, isNetworkError } from '../fetch-retry'

/** What Chrome's fetch() rejects with when no response comes back */
const dropped = () => new TypeError('Failed to fetch')
const ok = () => new Response(JSON.stringify({ week: 6 }), { status: 200, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchWithRetry', () => {
  it('tries again when a request gets no response, and returns the answer that does come back', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(dropped()).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)

    const res = await fetchWithRetry('/api/x', {}, [0, 0])

    expect(await res.json()).toEqual({ week: 6 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('gives up after one try per delay plus the first, and rethrows the network error', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.reject(dropped()))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchWithRetry('/api/x', {}, [0, 0])).rejects.toThrow('Failed to fetch')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('returns an HTTP error as-is without retrying: the server did answer', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"error":"Internal server error"}', { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)

    const res = await fetchWithRetry('/api/x', {}, [0, 0])

    expect(res.status).toBe(500)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('stops waiting to retry as soon as the request is aborted', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.reject(dropped()))
    vi.stubGlobal('fetch', fetchMock)
    const ac = new AbortController()

    const pending = fetchWithRetry('/api/x', { signal: ac.signal }, [60_000, 60_000])
    ac.abort()

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('isNetworkError', () => {
  it('is true for a dropped request and false for aborts and app errors', () => {
    expect(isNetworkError(dropped())).toBe(true)
    expect(isNetworkError(new DOMException('aborted', 'AbortError'))).toBe(false)
    expect(isNetworkError(new Error('Invalid or inactive link'))).toBe(false)
  })
})
