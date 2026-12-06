import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Admin } from '../server'

const sendMock = vi.fn()
vi.mock('resend', () => ({ Resend: class { emails = { send: sendMock } } }))

import { EMAIL_SEND_TIMEOUT_MS, REPICK_REMIND_COOLDOWN_MS, REPICK_SEND_BUDGET_MS, REPICK_SEND_GAP_MS, sendConfirmation, sendRepickNotice } from '../send'
import { bowlEntryUrl } from '../emails'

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

  it('stores the provider\'s reason with the link taken out, and logs only a fixed phrase', async () => {
    const ADDRESS = 'pat@example.com'
    const TOKEN = 'a'.repeat(48)
    const URL = bowlEntryUrl('pool', TOKEN)
    const spies = (['error', 'warn', 'log', 'info'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {}))
    const stored: string[] = []
    sendMock.mockResolvedValue({ error: { name: 'validation_error', message: `rejected ${ADDRESS}: ${URL} (token ${TOKEN})` } })
    const one = fakeAdmin()
    expect(await sendConfirmation(one.admin, 'e1', input, 'pool')).toBe(false)
    stored.push(String(one.updates[0].confirmation_error))
    sendMock.mockImplementation(() => { throw new Error(`boom ${URL} ${TOKEN}`) })
    const two = fakeAdmin()
    expect(await sendConfirmation(two.admin, 'e1', input, 'pool')).toBe(false)
    stored.push(String(two.updates[0].confirmation_error))

    for (const text of stored) {
      expect(text).not.toContain(TOKEN)
      expect(text).toContain('[link]')
    }
    expect(stored[0]).toBe(`rejected ${ADDRESS}: [link] (token [link])`)
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = JSON.stringify(call)
        expect(text).not.toContain(ADDRESS)
        expect(text).not.toContain(TOKEN)
        expect(text).not.toContain('rejected')
        expect(text).not.toContain('boom')
      }
    }
  })
})

/** An admin for the notice: one entrant whose stamp is compared and swapped atomically; every step is logged in order. */
function noticeAdmin(stamp: string | null, opts: { claimRows?: boolean } = {}) {
  const log: string[] = []
  const updates: Array<{ values: Record<string, unknown>; eq: Record<string, unknown>; is: Record<string, unknown>; selected: boolean }> = []
  const state = { stamp }
  const admin = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { email: 'pat@example.com', access_token: 'a'.repeat(48), repick_notice_sent_at: state.stamp }, error: null }) }) }),
      update: (values: Record<string, unknown>) => {
        const u = { values, eq: {} as Record<string, unknown>, is: {} as Record<string, unknown>, selected: false }
        const b = {
          eq: (c: string, v: unknown) => { u.eq[c] = v; return b },
          is: (c: string, v: unknown) => { u.is[c] = v; return b },
          select: () => { u.selected = true; return b },
          then: (resolve: (v: unknown) => unknown) => {
            updates.push(u)
            log.push(`update ${JSON.stringify(Object.keys(values))}`)
            const matches = ('repick_notice_sent_at' in u.eq ? u.eq.repick_notice_sent_at === state.stamp : true) &&
              ('repick_notice_sent_at' in u.is ? state.stamp === null : true)
            if (matches && 'repick_notice_sent_at' in values) state.stamp = values.repick_notice_sent_at as string | null
            const rows = u.selected ? (matches && opts.claimRows !== false ? [{ id: 'e1' }] : []) : null
            return Promise.resolve({ data: rows, error: null }).then(resolve)
          },
        }
        return b
      },
    }),
  }
  return { admin: admin as unknown as Admin, updates, log, state }
}

describe('sendRepickNotice', () => {
  const notice = { poolName: 'P', name: 'Pat', lockAt: '2026-12-12T17:00:00.000Z', entries: [{ entryName: 'Pat Picks', games: ['A: B vs C'] }] }
  const ADDRESS = 'pat@example.com'
  const TOKEN = 'a'.repeat(48)
  const SINCE = '2026-12-08T12:00:00.000Z'
  const send = (admin: Admin) => sendRepickNotice(admin, 'e1', notice, 'pool', SINCE)

  it('claims the stamp first, then sends, then clears the error; returns sent', async () => {
    const { admin, updates, log, state } = noticeAdmin(null)
    sendMock.mockImplementation(async () => { log.push('send'); return { error: null } })
    expect(await send(admin)).toBe('sent')
    expect(log).toEqual(['update ["repick_notice_sent_at"]', 'send', 'update ["repick_notice_error"]'])
    expect(updates[0]).toMatchObject({ eq: { id: 'e1' }, is: { repick_notice_sent_at: null }, selected: true })
    expect(updates[0].values.repick_notice_sent_at).toEqual(expect.any(String))
    expect(updates[1].values).toEqual({ repick_notice_error: null })
    expect(state.stamp).toEqual(updates[0].values.repick_notice_sent_at)
    const arg = sendMock.mock.calls[0][0]
    expect(arg.to).toBe(ADDRESS)
    expect(arg.subject).toBe('Pick needed: P')
    expect(arg.html).toContain(`/bowls/pool/e/${TOKEN}`)
  })

  it('a person stamped at or after sentSince is already: nothing written, nothing sent', async () => {
    for (const stamp of [SINCE, '2026-12-08T13:00:00.000Z']) {
      const { admin, updates } = noticeAdmin(stamp)
      expect(await send(admin)).toBe('already')
      expect(updates).toEqual([])
    }
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('a person stamped before sentSince is claimed on that exact stamp, then emailed', async () => {
    const old = '2026-12-08T11:00:00.000Z'
    const { admin, updates } = noticeAdmin(old)
    sendMock.mockResolvedValue({ error: null })
    expect(await send(admin)).toBe('sent')
    expect(updates[0]).toMatchObject({ eq: { id: 'e1', repick_notice_sent_at: old }, selected: true })
    expect(updates[0].is).toEqual({})
  })

  it('a claim that matches no row is already, and nothing is sent', async () => {
    const { admin, updates } = noticeAdmin(null, { claimRows: false })
    expect(await send(admin)).toBe('already')
    expect(updates).toHaveLength(1)
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('a failure after the claim puts a null stamp back to null and records the error', async () => {
    const { admin, updates, state } = noticeAdmin(null)
    sendMock.mockResolvedValue({ error: { name: 'validation_error', message: 'bad address' } })
    expect(await send(admin)).toBe('failed')
    expect(updates[1].values).toEqual({ repick_notice_sent_at: null, repick_notice_error: expect.stringContaining('bad address') })
    expect(state.stamp).toBeNull()
  })

  it('a failure after the claim puts an older stamp back as it was', async () => {
    const old = '2026-12-08T11:00:00.000Z'
    const { admin, updates, state } = noticeAdmin(old)
    sendMock.mockResolvedValue({ error: { name: 'validation_error', message: 'nope' } })
    expect(await send(admin)).toBe('failed')
    expect(updates[1].values).toMatchObject({ repick_notice_sent_at: old })
    expect(state.stamp).toBe(old)
  })

  it('returns quota when the daily quota is used, restoring the stamp and recording the error', async () => {
    const { admin, updates, state } = noticeAdmin(null)
    sendMock.mockResolvedValue({ error: { name: 'daily_quota_exceeded', message: 'You have reached your daily email sending quota.' } })
    expect(await send(admin)).toBe('quota')
    expect(updates[1].values).toEqual({ repick_notice_sent_at: null, repick_notice_error: expect.any(String) })
    expect(state.stamp).toBeNull()
  })

  it('returns quota for the monthly quota too, so the run stops the same way', async () => {
    const { admin, updates, state } = noticeAdmin(null)
    sendMock.mockResolvedValue({ error: { name: 'monthly_quota_exceeded', message: 'You have reached your monthly email sending quota.' } })
    expect(await send(admin)).toBe('quota')
    expect(updates[1].values).toEqual({ repick_notice_sent_at: null, repick_notice_error: expect.any(String) })
    expect(state.stamp).toBeNull()
  })

  it('returns failed after the timeout, restoring the stamp, with a timeout reason', async () => {
    sendMock.mockImplementation(() => new Promise(() => {}))
    const { admin, updates, state } = noticeAdmin(null)
    const p = send(admin)
    await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS)
    expect(await p).toBe('failed')
    expect(updates[1].values).toEqual({ repick_notice_sent_at: null, repick_notice_error: expect.stringMatching(/timed out/i) })
    expect(state.stamp).toBeNull()
  })

  it('does not let a throwing provider escape, and restores the stamp', async () => {
    sendMock.mockImplementation(() => { throw new Error('boom') })
    const { admin, state } = noticeAdmin(null)
    expect(await send(admin)).toBe('failed')
    expect(state.stamp).toBeNull()
  })

  it('logs neither the address nor the token, and stores no token, even when the provider error contains them', async () => {
    const spies = (['error', 'warn', 'log', 'info'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {}))
    const url = bowlEntryUrl('pool', TOKEN)
    sendMock.mockResolvedValue({ error: { name: 'validation_error', message: `rejected ${ADDRESS} ${url} ${TOKEN}` } })
    const first = noticeAdmin(null)
    await send(first.admin)
    sendMock.mockImplementation(() => { throw new Error(`boom ${ADDRESS} ${TOKEN}`) })
    const second = noticeAdmin(null)
    await send(second.admin)
    await send(noticeAdmin(SINCE).admin)
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = JSON.stringify(call)
        expect(text).not.toContain(ADDRESS)
        expect(text).not.toContain(TOKEN)
      }
    }
    const stored = [...first.updates, ...second.updates].map(u => u.values.repick_notice_error).filter(v => v !== undefined)
    expect(stored).toHaveLength(2)
    for (const text of stored) expect(String(text)).not.toContain(TOKEN)
    expect(stored[0]).toBe(`rejected ${ADDRESS} [link] [link]`)
  })

  it('exports the pacing constants', () => {
    expect(REPICK_SEND_GAP_MS).toBe(250)
    expect(REPICK_SEND_BUDGET_MS).toBe(18_000)
    expect(REPICK_REMIND_COOLDOWN_MS).toBe(600_000)
  })
})
