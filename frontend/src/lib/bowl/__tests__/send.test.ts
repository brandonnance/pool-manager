import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Admin } from '../server'

const sendMock = vi.fn()
vi.mock('resend', () => ({ Resend: class { emails = { send: sendMock } } }))

import { EMAIL_SEND_TIMEOUT_MS, REPICK_SEND_BUDGET_MS, REPICK_SEND_GAP_MS, sendConfirmation, sendRepickNotice } from '../send'

const input = { poolName: 'P', entryName: 'Pat Picks', lockAt: '2026-12-12T17:00:00.000Z', tiebreaker: 50, picks: [], champion: 'Indiana' }

/** An admin whose bowl_entrants table serves one entrant and records every update. */
function fakeAdmin() {
  const updates: Array<Record<string, unknown>> = []
  const admin = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { email: 'pat@example.com', access_token: 'a'.repeat(48) }, error: null }) }) }),
      update: (values: Record<string, unknown>) => ({ eq: async () => { updates.push(values); return { error: null } } }),
    }),
  }
  return { admin: admin as unknown as Admin, updates }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv('RESEND_API_KEY', 're_test')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  sendMock.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('sendConfirmation', () => {
  it('stamps the send and returns true when the provider answers', async () => {
    sendMock.mockResolvedValue({ error: null })
    const { admin, updates } = fakeAdmin()
    expect(await sendConfirmation(admin, 'e1', input, 'pool')).toBe(true)
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({ confirmation_error: null })
    expect(updates[0].confirmation_sent_at).toEqual(expect.any(String))
  })

  it('gives up on a provider that never answers: false after the limit, with a timeout reason recorded', async () => {
    sendMock.mockImplementation(() => new Promise(() => {}))
    const { admin, updates } = fakeAdmin()
    let result: boolean | undefined
    const p = sendConfirmation(admin, 'e1', input, 'pool').then(r => { result = r })
    await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS - 1)
    expect(result).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    await p
    expect(EMAIL_SEND_TIMEOUT_MS).toBe(8_000)
    expect(result).toBe(false)
    expect(updates).toEqual([{ confirmation_error: expect.stringMatching(/timed out/i) }])
  })

  it('a send that succeeds after the timeout changes nothing', async () => {
    let finish: (v: { error: null }) => void = () => {}
    sendMock.mockImplementation(() => new Promise(r => { finish = r }))
    const { admin, updates } = fakeAdmin()
    const p = sendConfirmation(admin, 'e1', input, 'pool')
    await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS)
    expect(await p).toBe(false)
    finish({ error: null })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(updates).toHaveLength(1)
    expect(updates[0]).not.toHaveProperty('confirmation_sent_at')
  })

  it('a send that fails after the timeout records nothing more and raises nothing', async () => {
    let fail: (e: Error) => void = () => {}
    sendMock.mockImplementation(() => new Promise((_r, rej) => { fail = rej }))
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      const { admin, updates } = fakeAdmin()
      const p = sendConfirmation(admin, 'e1', input, 'pool')
      await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS)
      expect(await p).toBe(false)
      fail(new Error('late boom'))
      await vi.advanceTimersByTimeAsync(1_000)
      expect(updates).toHaveLength(1)
      expect(updates[0]).toEqual({ confirmation_error: expect.stringMatching(/timed out/i) })
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  it('leaves no timer behind when the provider answers in time', async () => {
    sendMock.mockResolvedValue({ error: null })
    const { admin } = fakeAdmin()
    await sendConfirmation(admin, 'e1', input, 'pool')
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('sendRepickNotice', () => {
  const notice = { poolName: 'P', name: 'Pat', lockAt: '2026-12-12T17:00:00.000Z', entries: [{ entryName: 'Pat Picks', games: ['A: B vs C'] }] }
  const ADDRESS = 'pat@example.com'
  const TOKEN = 'a'.repeat(48)

  it('stamps repick_notice_sent_at, nulls the error, and returns sent', async () => {
    sendMock.mockResolvedValue({ error: null })
    const { admin, updates } = fakeAdmin()
    expect(await sendRepickNotice(admin, 'e1', notice, 'pool')).toBe('sent')
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({ repick_notice_error: null })
    expect(updates[0].repick_notice_sent_at).toEqual(expect.any(String))
    expect(updates[0]).not.toHaveProperty('confirmation_sent_at')
    const arg = sendMock.mock.calls[0][0]
    expect(arg.to).toBe(ADDRESS)
    expect(arg.subject).toBe('Pick needed: P')
    expect(arg.html).toContain(`/bowls/pool/e/${TOKEN}`)
  })

  it('returns quota when the provider says the daily quota is used, and records the error', async () => {
    sendMock.mockResolvedValue({ error: { name: 'daily_quota_exceeded', message: 'You have reached your daily email sending quota.' } })
    const { admin, updates } = fakeAdmin()
    expect(await sendRepickNotice(admin, 'e1', notice, 'pool')).toBe('quota')
    expect(updates).toEqual([{ repick_notice_error: expect.any(String) }])
  })

  it('returns failed for any other provider error, recording it and not stamping a send', async () => {
    sendMock.mockResolvedValue({ error: { name: 'validation_error', message: 'bad address' } })
    const { admin, updates } = fakeAdmin()
    expect(await sendRepickNotice(admin, 'e1', notice, 'pool')).toBe('failed')
    expect(updates).toEqual([{ repick_notice_error: expect.stringContaining('bad address') }])
  })

  it('returns failed after the timeout, with a timeout reason', async () => {
    sendMock.mockImplementation(() => new Promise(() => {}))
    const { admin, updates } = fakeAdmin()
    const p = sendRepickNotice(admin, 'e1', notice, 'pool')
    await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS)
    expect(await p).toBe('failed')
    expect(updates).toEqual([{ repick_notice_error: expect.stringMatching(/timed out/i) }])
  })

  it('does not let a throwing provider escape', async () => {
    sendMock.mockImplementation(() => { throw new Error('boom') })
    const { admin } = fakeAdmin()
    expect(await sendRepickNotice(admin, 'e1', notice, 'pool')).toBe('failed')
  })

  it('logs neither the address nor the token, even when the provider error contains them', async () => {
    const spies = (['error', 'warn', 'log', 'info'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {}))
    sendMock.mockResolvedValue({ error: { name: 'validation_error', message: `rejected ${ADDRESS} ${TOKEN}` } })
    const { admin } = fakeAdmin()
    await sendRepickNotice(admin, 'e1', notice, 'pool')
    sendMock.mockImplementation(() => { throw new Error(`boom ${ADDRESS} ${TOKEN}`) })
    await sendRepickNotice(admin, 'e1', notice, 'pool')
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = JSON.stringify(call)
        expect(text).not.toContain(ADDRESS)
        expect(text).not.toContain(TOKEN)
      }
    }
  })

  it('exports the pacing constants', () => {
    expect(REPICK_SEND_GAP_MS).toBe(250)
    expect(REPICK_SEND_BUDGET_MS).toBe(18_000)
  })
})
