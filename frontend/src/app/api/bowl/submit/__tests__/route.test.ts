import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { submitEntry } from '@/lib/bowl/server'
import { POST, maxDuration } from '../route'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => ({})) }))
vi.mock('@/lib/bowl/server', () => ({ submitEntry: vi.fn() }))

const submit = vi.mocked(submitEntry)

/** Each test uses its own address, so the route's per-address limiter starts fresh. */
let ip = 0
const nextIp = () => `198.51.100.${++ip}`

function post(body: unknown, addr: string, raw = false) {
  return new NextRequest('http://localhost/api/bowl/submit', {
    method: 'POST',
    body: raw ? String(body) : JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': addr },
  })
}

const entry = { slug: 'bowl-test', version: 'v1', name: 'Pat', email: 'pat@example.com', entryName: 'Pat Picks', tiebreaker: '52', bowlPicks: {}, bracket: {} }
const saved = { ok: true, entrantId: 'entrant-id-123', entryId: 'entry-id-456', isNewEntrant: true, entryName: 'Pat Picks', emailed: true } as const

beforeEach(() => {
  submit.mockReset()
  submit.mockResolvedValue(saved)
})

describe('POST /api/bowl/submit', () => {
  it('gives the request 30 seconds (the confirmation email alone may wait 8)', () => {
    expect(maxDuration).toBe(30)
  })

  it('refuses a filled honeypot with a definite 400 and saves nothing', async () => {
    const res = await POST(post({ ...entry, trap: 'https://spam.example' }, nextIp()))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'blocked', message: "That didn't go through. Reload the page and try again." })
    expect(submit).not.toHaveBeenCalled()
  })

  it('treats a blank honeypot as a real entry, and does not pass the honeypot or the slug on', async () => {
    const res = await POST(post({ ...entry, trap: '  ' }, nextIp()))
    expect(res.status).toBe(200)
    expect(submit).toHaveBeenCalledTimes(1)
    const [, slug, input] = submit.mock.calls[0]
    expect(slug).toBe('bowl-test')
    expect(input).not.toHaveProperty('trap')
    expect(input).not.toHaveProperty('slug')
  })

  it('counts honeypot hits against the rate limit', async () => {
    const addr = nextIp()
    for (let i = 0; i < 60; i++) expect((await POST(post({ ...entry, trap: 'x' }, addr))).status).toBe(400)
    const res = await POST(post(entry, addr))
    expect(res.status).toBe(429)
    expect(submit).not.toHaveBeenCalled()
  })

  it('answers 429 past 60 tries an hour from one address, without calling submitEntry', async () => {
    const addr = nextIp()
    for (let i = 0; i < 60; i++) expect((await POST(post(entry, addr))).status).toBe(200)
    const res = await POST(post(entry, addr))
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ message: 'Too many tries. Wait a bit and try again.' })
    expect(submit).toHaveBeenCalledTimes(60)
    // Another address is not held up.
    expect((await POST(post(entry, nextIp()))).status).toBe(200)
  })

  it('answers a saved entry with exactly the documented keys: no token, entrant id or entry id', async () => {
    const res = await POST(post(entry, nextIp()))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ ok: true, entryName: 'Pat Picks', emailed: true })
    const text = JSON.stringify(body)
    for (const secret of ['entrant-id-123', 'entry-id-456', 'token']) expect(text).not.toContain(secret)
  })

  it('answers malformed JSON, a non-object body and a bad slug with 400, without calling submitEntry', async () => {
    for (const req of [
      post('{"slug": "bowl-test",', nextIp(), true),
      post('null', nextIp(), true),
      post([entry], nextIp()),
      post({ ...entry, slug: 'no spaces allowed' }, nextIp()),
    ]) {
      const res = await POST(req)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ message: 'Invalid request.' })
    }
    expect(submit).not.toHaveBeenCalled()
  })

  it('passes a refusal through with its status, code and message', async () => {
    submit.mockResolvedValue({ ok: false, status: 409, code: 'locked', message: 'Entries are closed. The first game has kicked off.' })
    const res = await POST(post(entry, nextIp()))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ code: 'locked', message: 'Entries are closed. The first game has kicked off.' })
  })

  it('answers 500 with no detail when saving throws', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    submit.mockRejectedValue(new Error('connection reset by peer'))
    const res = await POST(post(entry, nextIp()))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ message: 'Something went wrong. Try again.' })
    expect(JSON.stringify(logged.mock.calls)).not.toContain('pat@example.com')
    logged.mockRestore()
  })
})
