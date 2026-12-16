import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { PlayerApp } from '../player-app'
import type { BoardPayload, NdGame, NdWeek } from '@/lib/desperation/types'
import { ndGame } from '@/lib/desperation/__tests__/memory-admin'

function week(n: number, status: NdWeek['status']): NdWeek {
  return { id: `w${n}`, season_year: 2026, week_number: n, lock_at: '2026-10-25T17:00:00Z', first_kickoff_at: null, last_kickoff_at: null, status, finalized_at: null }
}

const W6 = week(6, 'final')
const W7 = week(7, 'open')

function payload(w: NdWeek): BoardPayload {
  return {
    week: w,
    games: [],
    countsVisible: w.status === 'final',
    entries: [{ id: 'me', name: 'MJACO', isMe: true, pickCount: 0, picks: {}, score: null, seasonPoints: 0, weekly: [] }],
    currentWeek: 7,
    nextOpenWeek: null,
    weeks: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ week_number: n, status: n === 7 ? 'open' : 'final', lock_at: '2026-10-25T17:00:00Z' })),
    serverNow: '2026-10-20T17:14:00Z',
  }
}

const boardResponse = (w: NdWeek) =>
  new Response(JSON.stringify(payload(w)), { status: 200, headers: { 'Content-Type': 'application/json' } })

/** What Chrome's fetch() rejects with when the response never arrives */
const dropped = () => Promise.reject(new TypeError('Failed to fetch'))

function requestedWeeks(fetchMock: ReturnType<typeof vi.fn>): string[] {
  return fetchMock.mock.calls
    .map(([url]) => new URL(String(url), 'http://localhost'))
    .filter((u) => u.pathname === '/api/desperation/board')
    .map((u) => u.searchParams.get('week') ?? '')
}

/** Long enough for every retry to run, short of the toast timing out */
const settle = () => act(() => vi.advanceTimersByTimeAsync(2_500))

function renderApp(initial: BoardPayload = payload(W7)) {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(
    <>
      <PlayerApp token={'a'.repeat(48)} poolName="NFL Desperation 2026" entryName="MJACO" initial={initial} />
      <Toaster />
    </>
  )
  return user
}

beforeEach(() => {
  // shouldAdvanceTime: Testing Library's async wrapper waits on a real 0ms timeout
  // it only knows to flush under Jest, so a fully frozen clock hangs every click.
  vi.useFakeTimers({ now: new Date('2026-10-20T17:14:00Z'), shouldAdvanceTime: true })
})

afterEach(() => {
  toast.dismiss()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('PlayerApp week arrows', () => {
  it('when a week fails to load, the arrows keep counting from the week on screen', async () => {
    const fetchMock = vi.fn(dropped)
    vi.stubGlobal('fetch', fetchMock)
    const user = renderApp()

    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    await settle()
    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    await settle()

    expect(screen.getByText('Week 7')).toBeInTheDocument()
    expect(new Set(requestedWeeks(fetchMock))).toEqual(new Set(['6']))
  })

  it('two quick clicks still go back two weeks while the first is loading', async () => {
    // Never answers; rejects only when the app aborts it for a newer load
    const slow = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))
    const fetchMock = vi.fn(slow)
    vi.stubGlobal('fetch', fetchMock)
    const user = renderApp()

    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    await user.click(screen.getByRole('button', { name: 'Previous week' }))

    expect(requestedWeeks(fetchMock)).toEqual(['6', '5'])
  })

  it('a dropped response is retried and the week still loads', async () => {
    const fetchMock = vi.fn().mockImplementationOnce(dropped).mockResolvedValueOnce(boardResponse(W6))
    vi.stubGlobal('fetch', fetchMock)
    const user = renderApp()

    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    await settle()

    expect(screen.getByText('Week 6')).toBeInTheDocument()
    expect(screen.queryByText(/couldn.t reach/i)).not.toBeInTheDocument()
  })

  it('when the server stays unreachable, the player gets a plain message and a reload button, not the browser error', async () => {
    vi.stubGlobal('fetch', vi.fn(dropped))
    const user = renderApp()

    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    await settle()

    expect(screen.getByText(/couldn.t reach the server/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
    expect(screen.queryByText(/failed to fetch/i)).not.toBeInTheDocument()
  })
})

describe('PlayerApp picks', () => {
  const game = ndGame('g1', 7, { home_abbr: 'DEN', away_abbr: 'BUF' }) as unknown as NdGame
  const picked: BoardPayload = {
    ...payload(W7), games: [game],
    entries: [{ ...payload(W7).entries[0], picks: { g1: 'home' } }],
  }
  const answer = (status: number, body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

  it('a removed pick that did not save comes back, with a message', async () => {
    vi.stubGlobal('fetch', answer(500, { error: "That change didn't save. Please try again." }))
    const user = renderApp(picked)

    await user.click(screen.getByRole('button', { name: /DEN/, pressed: true }))
    await settle()

    expect(screen.getByRole('button', { name: /DEN/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText("That change didn't save. Please try again.")).toBeInTheDocument()
  })

  it('a saved pick stays on screen when the server could not read the week back', async () => {
    vi.stubGlobal('fetch', answer(200, { success: true, picks: null, savedAt: '2026-10-20T17:14:00Z' }))
    const user = renderApp(picked)

    await user.click(screen.getByRole('button', { name: /BUF/ }))
    await settle()

    expect(screen.getByRole('button', { name: /BUF/ })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('PlayerApp name edit', () => {
  it('a name save that never reaches the server says so in plain words', async () => {
    vi.stubGlobal('fetch', vi.fn(dropped))
    const user = renderApp()

    await user.click(screen.getByRole('button', { name: /edit your name/i }))
    const input = screen.getByRole('textbox', { name: 'Name on the board' })
    await user.clear(input)
    await user.type(input, 'Matt J{Enter}')
    await settle()

    expect(screen.getByText(/couldn.t reach the server/i)).toBeInTheDocument()
    expect(screen.queryByText(/failed to fetch/i)).not.toBeInTheDocument()
  })
})
