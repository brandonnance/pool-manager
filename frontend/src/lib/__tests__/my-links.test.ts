import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sendMock = vi.fn()
vi.mock('resend', () => ({ Resend: class { emails = { send: sendMock } } }))

import { LINKS_COOLDOWN_MS, sendMyLinks } from '../my-links'
import { myLinksEmail } from '../my-links-email'

const NOW = new Date('2026-12-17T18:00:00.000Z')
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const BOWL_TOKEN = 'b'.repeat(48)
const ND_TOKEN = 'd'.repeat(48)

type Row = Record<string, unknown> & { id: string; email: string; active: boolean }
const bowlRow = (over: Partial<Row> = {}): Row => ({
  id: 'e1', email: 'pat@example.com', active: true, access_token: BOWL_TOKEN, confirmation_sent_at: ago(86_400_000), confirmation_error: null,
  bowl_pools: { public_slug: 'bowls-26', pools: { name: 'Bowl Buster 2026', archived_at: null } }, ...over,
})
const ndRow = (over: Partial<Row> = {}): Row => ({
  id: 'n1', email: 'pat@example.com', active: true, access_token: ND_TOKEN, invite_sent_at: null,
  nd_pools: { public_slug: 'desp-26', pools: { name: 'NFL Desperation 2026', archived_at: null } }, ...over,
})

/** The two entry tables in memory, with just the filters sendMyLinks uses. */
function fakeAdmin(tables: { bowl_entrants?: Row[]; nd_entries?: Row[] }, broken?: string) {
  const data: Record<string, Row[]> = { bowl_entrants: tables.bowl_entrants ?? [], nd_entries: tables.nd_entries ?? [] }
  const from = (table: string) => {
    let patch: Record<string, unknown> | null = null
    const tests: Array<(r: Row) => boolean> = []
    const run = () => {
      if (broken === table) return { data: null, error: { message: 'down' } }
      const hit = data[table].filter((r) => tests.every((t) => t(r)))
      const before = hit.map((r) => ({ ...r }))
      if (patch) for (const r of hit) Object.assign(r, patch)
      return { data: patch ? hit.map((r) => ({ id: r.id })) : before, error: null }
    }
    const q = {
      select: () => q,
      update: (values: Record<string, unknown>) => { patch = values; return q },
      eq: (col: string, v: unknown) => { tests.push((r) => r[col] === v); return q },
      in: (col: string, vs: unknown[]) => { tests.push((r) => vs.includes(r[col])); return q },
      or: (expr: string) => {
        const m = /^(\w+)\.is\.null,\1\.lt\.(.+)$/.exec(expr)!
        tests.push((r) => r[m[1]] === null || Date.parse(String(r[m[1]])) < Date.parse(m[2]))
        return q
      },
      then: (done: (v: unknown) => unknown) => Promise.resolve(run()).then(done),
    }
    return q
  }
  return { admin: { from } as unknown as Parameters<typeof sendMyLinks>[0], data }
}

let logged: string[] = []
beforeEach(() => {
  vi.stubEnv('RESEND_API_KEY', 're_test')
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://drewsbracket.com')
  logged = []
  vi.spyOn(console, 'error').mockImplementation((...args) => { logged.push(args.map(String).join(' ')) })
  sendMock.mockReset().mockResolvedValue({ error: null })
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.useRealTimers() })

describe('sendMyLinks', () => {
  it('emails one message with the private link of every pool the person is in', async () => {
    const { admin, data } = fakeAdmin({ bowl_entrants: [bowlRow()], nd_entries: [ndRow()] })
    expect(await sendMyLinks(admin, '  Pat@Example.com ', NOW)).toBe('sent')
    expect(sendMock).toHaveBeenCalledTimes(1)
    const mail = sendMock.mock.calls[0][0]
    expect(mail.to).toBe('pat@example.com')
    expect(mail.html).toContain(`https://drewsbracket.com/bowls/bowls-26/e/${BOWL_TOKEN}`)
    expect(mail.html).toContain(`https://drewsbracket.com/desperation/desp-26/e/${ND_TOKEN}`)
    // Each pool keeps its own note of when the link last went out
    expect(data.bowl_entrants[0].confirmation_sent_at).toBe(NOW.toISOString())
    expect(data.nd_entries[0].invite_sent_at).toBe(NOW.toISOString())
  })

  it('sends nothing to an address that is in no pool', async () => {
    const { admin } = fakeAdmin({ bowl_entrants: [bowlRow()] })
    expect(await sendMyLinks(admin, 'someone@example.com', NOW)).toBe('none')
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('never sends a link the commissioner turned off, nor one to an archived pool', async () => {
    const { admin } = fakeAdmin({
      bowl_entrants: [bowlRow({ active: false })],
      nd_entries: [ndRow({ nd_pools: { public_slug: 'old', pools: { name: 'Old', archived_at: '2026-02-01T00:00:00Z' } } })],
    })
    expect(await sendMyLinks(admin, 'pat@example.com', NOW)).toBe('none')
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('does not email the same person twice within the cooldown', async () => {
    const { admin } = fakeAdmin({ bowl_entrants: [bowlRow()], nd_entries: [ndRow()] })
    expect(await sendMyLinks(admin, 'pat@example.com', NOW)).toBe('sent')
    expect(await sendMyLinks(admin, 'pat@example.com', new Date(NOW.getTime() + LINKS_COOLDOWN_MS - 1000))).toBe('recent')
    expect(sendMock).toHaveBeenCalledTimes(1)
    expect(await sendMyLinks(admin, 'pat@example.com', new Date(NOW.getTime() + LINKS_COOLDOWN_MS + 1000))).toBe('sent')
    expect(sendMock).toHaveBeenCalledTimes(2)
  })

  it('sends every link when only one pool emailed them a moment ago', async () => {
    const { admin } = fakeAdmin({ bowl_entrants: [bowlRow({ confirmation_sent_at: ago(10_000) })], nd_entries: [ndRow()] })
    expect(await sendMyLinks(admin, 'pat@example.com', NOW)).toBe('sent')
    expect(sendMock.mock.calls[0][0].html).toContain(BOWL_TOKEN)
    expect(sendMock.mock.calls[0][0].html).toContain(ND_TOKEN)
  })

  it.each([
    ['refuses it', () => sendMock.mockResolvedValue({ error: { name: 'daily_quota_exceeded', message: `no ${BOWL_TOKEN} pat@example.com` } })],
    ['throws', () => sendMock.mockRejectedValue(new Error(`boom ${BOWL_TOKEN} pat@example.com`))],
  ])('puts the stamps back when the provider %s, and logs no address and no link', async (_how, arrange) => {
    arrange()
    const sentBefore = ago(86_400_000)
    const { admin, data } = fakeAdmin({ bowl_entrants: [bowlRow({ confirmation_sent_at: sentBefore })], nd_entries: [ndRow()] })
    expect(await sendMyLinks(admin, 'pat@example.com', NOW)).toBe('failed')
    expect(data.bowl_entrants[0].confirmation_sent_at).toBe(sentBefore)
    expect(data.nd_entries[0].invite_sent_at).toBeNull()
    // The commissioner's Entries card and the home page show this one as not sent
    expect(data.bowl_entrants[0].confirmation_error).toEqual(expect.any(String))
    expect(logged.length).toBeGreaterThan(0)
    for (const line of [...logged, String(data.bowl_entrants[0].confirmation_error)]) {
      expect(line).not.toContain(BOWL_TOKEN)
      expect(line).not.toContain('pat@example.com')
    }
  })

  it('a send that goes through clears an earlier failure', async () => {
    const { admin, data } = fakeAdmin({ bowl_entrants: [bowlRow({ confirmation_error: 'old trouble' })] })
    expect(await sendMyLinks(admin, 'pat@example.com', NOW)).toBe('sent')
    expect(data.bowl_entrants[0].confirmation_error).toBeNull()
  })

  it('sends nothing when one of the lists cannot be read: half the links would look like all of them', async () => {
    const { admin } = fakeAdmin({ bowl_entrants: [bowlRow()], nd_entries: [ndRow()] }, 'nd_entries')
    expect(await sendMyLinks(admin, 'pat@example.com', NOW)).toBe('failed')
    expect(sendMock).not.toHaveBeenCalled()
  })
})

describe('myLinksEmail', () => {
  const one = [{ kind: 'Bowl Buster' as const, pool: 'Drew & Co <b>', url: 'https://x.test/bowls/a/e/t' }]
  it('names the pool when there is one, and escapes it', () => {
    const mail = myLinksEmail(one)
    expect(mail.subject).toBe('Your Drew & Co <b> link')
    expect(mail.html).toContain('Drew &amp; Co &lt;b&gt;')
    expect(mail.html).not.toContain('Co <b>')
  })
  it('lists each pool with its own button when there are more', () => {
    const mail = myLinksEmail([...one, { kind: 'NFL Desperation', pool: 'Week by week', url: 'https://x.test/desperation/b/e/u' }])
    expect(mail.subject).toBe('Your pool links')
    expect(mail.html.match(/Open my picks/g)).toHaveLength(2)
  })
  it('says what to do with it: keep it private, or ignore it', () => {
    const { html } = myLinksEmail(one)
    expect(html).toMatch(/private/i)
    expect(html).toMatch(/didn.t ask for this/i)
  })
})
