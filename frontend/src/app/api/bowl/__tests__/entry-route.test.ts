import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { saveEntry, saveRefusal } from '@/lib/bowl/entry-save'
import { readSubmitResponse } from '@/lib/bowl/submit-view'
import { POST } from '../entry/route'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => ({})) }))
vi.mock('@/lib/bowl/entry-save', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/bowl/entry-save')>()),
  saveEntry: vi.fn(),
}))

const save = vi.mocked(saveEntry)
const TOKEN = 'a1'.repeat(24)
const sheet = { bowls: [] }

let ip = 0
const nextIp = () => `203.0.113.${++ip}`

function post(body: unknown, addr: string, raw = false) {
  return new NextRequest('http://localhost/api/bowl/entry', {
    method: 'POST',
    body: raw ? String(body) : JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': addr },
  })
}

const body = { slug: 'bowl-test', token: TOKEN, entryId: 'ey-1', action: 'repick', picks: { g1: '20' }, version: 'v1' }

beforeEach(() => {
  save.mockReset()
  save.mockResolvedValue({ ok: true, entryId: 'ey-1' })
})

/** The reply as the page reads it. */
async function read(res: Response) {
  return readSubmitResponse(res.status, await res.json(), sheet)
}

describe('POST /api/bowl/entry', () => {
  it('answers a save with 200 { ok: true } and passes slug, token and the rest on', async () => {
    const res = await POST(post(body, nextIp()))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json).toEqual({ ok: true })
    expect(await read(await POST(post(body, nextIp())))).toMatchObject({ kind: 'done' })
    const [, slug, token, rest] = save.mock.calls[0]
    expect([slug, token]).toEqual(['bowl-test', TOKEN])
    expect(rest).toEqual({ entryId: 'ey-1', action: 'repick', picks: { g1: '20' }, version: 'v1' })
  })

  it('turns each result into its reply, readable by readSubmitResponse', async () => {
    save.mockResolvedValue({ ok: false, status: 400, errors: [{ code: 'invalid_pick', gameId: 'g1', message: 'Nope.' }] })
    let res = await POST(post(body, nextIp()))
    expect(res.status).toBe(400)
    expect(await read(await POST(post(body, nextIp())))).toMatchObject({ kind: 'invalid' })

    save.mockResolvedValue({ ok: false, status: 400, errors: [{ code: 'stale_sheet', message: 'Reload.' }] })
    expect(await read(await POST(post(body, nextIp())))).toEqual({ kind: 'stale', message: 'Reload.' })

    save.mockResolvedValue(saveRefusal('entry_name_taken'))
    res = await POST(post(body, nextIp()))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ code: 'entry_name_taken', message: 'That entry name is taken. Pick another.' })
    expect(await read(await POST(post(body, nextIp())))).toMatchObject({ kind: 'taken' })

    for (const code of ['not_found', 'locked', 'edits_off', 'not_needed'] as const) {
      save.mockResolvedValue(saveRefusal(code))
      res = await POST(post(body, nextIp()))
      expect(res.status).toBe(code === 'not_found' ? 404 : 409)
      expect(await read(await POST(post(body, nextIp())))).toEqual({ kind: 'refused', message: saveRefusal(code).message })
    }
  })

  it('answers malformed JSON, a non-object body, a bad slug and a missing token with 400, without saving', async () => {
    for (const req of [
      post('{"slug":', nextIp(), true),
      post('null', nextIp(), true),
      post([body], nextIp()),
      post({ ...body, slug: 'no spaces allowed' }, nextIp()),
      post({ ...body, token: undefined }, nextIp()),
    ]) {
      const res = await POST(req)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ message: 'Invalid request.' })
    }
    expect(save).not.toHaveBeenCalled()
  })

  it('answers 429 on the 121st try an hour from one address for one slug', async () => {
    const addr = nextIp()
    for (let i = 0; i < 120; i++) expect((await POST(post(body, addr))).status).toBe(200)
    const res = await POST(post(body, addr))
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ message: 'Too many tries. Wait a bit and try again.' })
    expect(save).toHaveBeenCalledTimes(120)
    expect((await POST(post({ ...body, slug: 'other-pool' }, addr))).status).toBe(200)
    expect((await POST(post(body, nextIp()))).status).toBe(200)
  })

  it('answers 500 with no detail when saving throws, and the token is in no reply or log', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    save.mockRejectedValue(new Error('connection reset by peer'))
    const res = await POST(post(body, nextIp()))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ message: 'Something went wrong. Try again.' })
    expect(logged).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(logged.mock.calls)).not.toContain(TOKEN)

    save.mockResolvedValue(saveRefusal('not_found'))
    expect(JSON.stringify(await (await POST(post(body, nextIp()))).json())).not.toContain(TOKEN)
    logged.mockRestore()
  })
})
