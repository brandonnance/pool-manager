import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { loadBoard, type Board } from '@/lib/bowl/board'
import { GET, dynamic } from '../route'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => ({})) }))
vi.mock('@/lib/bowl/board', () => ({ loadBoard: vi.fn() }))

const load = vi.mocked(loadBoard)
const board = { poolName: 'Office Pool', slug: 'bowl-test', seasonYear: 2026, lockAt: '2026-12-12T17:00:00.000Z', syncedAt: null, games: [], teams: {}, entries: [] } as Board
const get = (qs: string) => GET(new NextRequest(`http://localhost/api/bowl/board${qs}`))

beforeEach(() => {
  load.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GET /api/bowl/board', () => {
  it('is never cached by Next', () => expect(dynamic).toBe('force-dynamic'))

  it('returns the board once locked, never reusable by a browser, and lets Vercel\'s CDN hold it for 10 seconds', async () => {
    load.mockResolvedValue({ state: 'locked', board })
    const res = await get('?slug=bowl-test')
    expect(res.status).toBe(200)
    // Not no-store, no-cache or private: Vercel's CDN caches no reply that says any of those.
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate')
    expect(res.headers.get('Vercel-CDN-Cache-Control')).toBe('max-age=10')
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex')
    expect(await res.json()).toEqual({ board })
    expect(load).toHaveBeenCalledWith(expect.anything(), 'bowl-test')
  })

  it('refuses before the lock', async () => {
    load.mockResolvedValue({ state: 'not_locked', entryState: 'open' })
    const res = await get('?slug=bowl-test')
    expect(res.status).toBe(403)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('Vercel-CDN-Cache-Control')).toBeNull()
    expect(await res.json()).toEqual({ error: 'not_locked' })
  })

  it.each(['', '?slug=', '?slug=a', '?slug=has space', '?slug=UP_per!'])('404s a missing or malformed slug (%s) without reading anything', async qs => {
    const res = await get(qs)
    expect(res.status).toBe(404)
    expect(res.headers.get('Vercel-CDN-Cache-Control')).toBeNull()
    expect(await res.json()).toEqual({ error: 'not_found' })
    expect(load).not.toHaveBeenCalled()
  })

  it('404s an unknown slug', async () => {
    load.mockResolvedValue(null)
    const res = await get('?slug=nobody-here')
    expect(res.status).toBe(404)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('Vercel-CDN-Cache-Control')).toBeNull()
    expect(await res.json()).toEqual({ error: 'not_found' })
  })

  it('answers 500 unavailable with no detail when the read throws, logging a fixed phrase and the message', async () => {
    load.mockRejectedValue(new Error('db password=hunter2 exploded'))
    const res = await get('?slug=bowl-test')
    expect(res.status).toBe(500)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('Vercel-CDN-Cache-Control')).toBeNull()
    const text = JSON.stringify(await res.json())
    expect(text).toBe('{"error":"unavailable"}')
    expect(console.error).toHaveBeenCalledWith('[bowl/board] could not load the board:', 'db password=hunter2 exploded')
  })
})
