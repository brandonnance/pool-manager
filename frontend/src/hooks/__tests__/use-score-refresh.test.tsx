import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

import { useScoreRefresh } from '../use-score-refresh'
import { resetPageFreshnessForTests } from '../use-page-freshness'

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('useScoreRefresh on tab return', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-08T12:00:00Z'))
    refresh.mockClear()
    fetchMock.mockReset()
    resetPageFreshnessForTests()
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('refreshes the page on return even when the request changed nothing (throttled)', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ throttled: true, gamesUpdated: 0, winnersUpdated: 0 }),
    })
    const onChanged = vi.fn()
    renderHook(() => useScoreRefresh('pool-1', { enabled: true, onChanged }))
    await act(async () => {
      setVisibility('visible')
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('refreshes on return even when the request fails', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    renderHook(() => useScoreRefresh('pool-1', { enabled: true }))
    await act(async () => {
      setVisibility('visible')
    })
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('the 60-second tick does not refresh the page when nothing changed', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ gamesUpdated: 0 }) })
    renderHook(() => useScoreRefresh('pool-1', { enabled: true }))
    await act(async () => {
      vi.advanceTimersByTime(60_000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(refresh).not.toHaveBeenCalled()
  })
})
