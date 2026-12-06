import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { Board, BoardGame } from '@/lib/bowl/board'
import { useBoard } from '../board/use-board'

const NOW = new Date('2026-12-27T21:55:00Z')
const LIVE_DELAY = 30_000
const IDLE_DELAY = 300_000
const URL = '/api/bowl/board?slug=office-pool'

const team = (id: string) => ({ id, abbr: id.toUpperCase(), name: `Team ${id}`, rank: null, logo: null })
const gator: BoardGame = {
  id: 'g1', round: 'bowl', status: 'in_progress', voided: false, home: team('a'), away: team('b'),
  homeScore: 14, awayScore: 7, slot: null, name: 'Gator Bowl', kickoffAt: '2026-12-27T20:00:00Z',
  kickoffTbd: false, period: 3, clock: '4:12', voidReason: null,
}
const boardAt = (homeScore: number, over: Partial<BoardGame> = {}): Board => ({
  poolName: 'Office Pool', slug: 'office-pool', seasonYear: 2026, lockAt: '2026-12-27T17:00:00Z',
  syncedAt: '2026-12-27T21:54:30Z', games: [{ ...gator, homeScore, ...over }],
  teams: { a: { abbr: 'A', name: 'Team a' }, b: { abbr: 'B', name: 'Team b' } }, entries: [],
})

const ok = (board: Board) => Promise.resolve({ ok: true, status: 200, json: async () => ({ board }) } as Response)
const serverError = () => Promise.resolve({ ok: false, status: 500, json: async () => ({ error: 'unavailable' }) } as Response)
const hang = (_url: string, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')))
  })

let fetchMock: ReturnType<typeof vi.fn>
let visibility: DocumentVisibilityState = 'visible'
const setVisibility = (v: DocumentVisibilityState) =>
  act(async () => {
    visibility = v
    document.dispatchEvent(new Event('visibilitychange'))
  })

/** Moves the fake clock and lets every fetch and state update it set off settle. */
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(document, 'visibilityState')
})

describe('useBoard', () => {
  it('fetches again after the poll delay and swaps in the new board', async () => {
    const first = boardAt(14)
    const second = boardAt(21)
    const third = boardAt(28)
    fetchMock.mockImplementationOnce(() => ok(second)).mockImplementationOnce(() => ok(third))
    const { result } = renderHook(() => useBoard('office-pool', first))
    expect(result.current).toEqual({ board: first, stale: false })

    await advance(LIVE_DELAY - 1)
    expect(fetchMock).not.toHaveBeenCalled()
    await advance(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(URL, expect.objectContaining({ cache: 'no-store' }))
    expect(result.current.board).toEqual(second)

    await advance(LIVE_DELAY)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.current).toEqual({ board: third, stale: false })
  })

  it('waits five minutes between fetches when no game is in play', async () => {
    const quiet = boardAt(14, { status: 'final' })
    fetchMock.mockImplementation(() => ok(quiet))
    renderHook(() => useBoard('office-pool', quiet))
    await advance(IDLE_DELAY - 1)
    expect(fetchMock).not.toHaveBeenCalled()
    await advance(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('never has two requests in flight', async () => {
    fetchMock.mockImplementation(hang)
    renderHook(() => useBoard('office-pool', boardAt(14)))
    await advance(LIVE_DELAY)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // A poll timer firing again while the first request is still out starts nothing.
    await advance(LIVE_DELAY)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // Nor does the tab coming back into view.
    await setVisibility('hidden')
    await setVisibility('visible')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('gives up on a request that hangs, counts it as a failure and carries on polling', async () => {
    fetchMock.mockImplementationOnce(hang).mockImplementationOnce(() => ok(boardAt(21)))
    const { result } = renderHook(() => useBoard('office-pool', boardAt(14)))
    await advance(LIVE_DELAY)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const signal = (fetchMock.mock.calls[0][1] as RequestInit).signal!
    await advance(40_000)
    expect(signal.aborted).toBe(true)
    await advance(LIVE_DELAY)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.current.board.games[0].homeScore).toBe(21)
  })

  it('does not fetch while the tab is hidden and fetches once when it is shown again', async () => {
    const second = boardAt(21)
    fetchMock.mockImplementation(() => ok(second))
    visibility = 'hidden'
    const { result } = renderHook(() => useBoard('office-pool', boardAt(14)))

    await advance(10 * 60_000)
    expect(fetchMock).not.toHaveBeenCalled()

    await setVisibility('visible')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current.board).toEqual(second)

    // Then back on the normal delay, counted from that fetch.
    await advance(LIVE_DELAY - 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps the last board when a fetch fails, and reports stale after two failures in a row', async () => {
    const first = boardAt(14)
    const second = boardAt(21)
    fetchMock
      .mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')))
      .mockImplementationOnce(serverError)
      .mockImplementationOnce(() => ok(second))
      .mockImplementationOnce(serverError)
    const { result } = renderHook(() => useBoard('office-pool', first))

    await advance(LIVE_DELAY)
    expect(result.current).toEqual({ board: first, stale: false })
    await advance(LIVE_DELAY)
    expect(result.current).toEqual({ board: first, stale: true })
    await advance(LIVE_DELAY)
    expect(result.current).toEqual({ board: second, stale: false })
    // One failure after a success is not two in a row.
    await advance(LIVE_DELAY)
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(result.current).toEqual({ board: second, stale: false })
  })

  it('stops on unmount', async () => {
    fetchMock.mockImplementation(hang)
    const { unmount } = renderHook(() => useBoard('office-pool', boardAt(14)))
    await advance(LIVE_DELAY)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const signal = (fetchMock.mock.calls[0][1] as RequestInit).signal!

    unmount()
    expect(signal.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)

    await advance(10 * 60_000)
    await setVisibility('hidden')
    await setVisibility('visible')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('ignores a response that lands after unmount', async () => {
    let answer: (r: Response) => void = () => {}
    fetchMock.mockImplementation(() => new Promise<Response>(resolve => { answer = resolve }))
    const errors = vi.spyOn(console, 'error')
    const { result, unmount } = renderHook(() => useBoard('office-pool', boardAt(14)))
    await advance(LIVE_DELAY)
    const shown = result.current.board

    unmount()
    await act(async () => {
      answer({ ok: true, status: 200, json: async () => ({ board: boardAt(99) }) } as Response)
    })
    await advance(10 * 60_000)
    expect(result.current.board).toBe(shown)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(errors).not.toHaveBeenCalled()
  })
})
