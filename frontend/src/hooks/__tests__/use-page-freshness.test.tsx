import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

import { usePageFreshness, resetPageFreshnessForTests } from '../use-page-freshness'

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('usePageFreshness', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-08T12:00:00Z'))
    refresh.mockClear()
    resetPageFreshnessForTests()
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('refreshes when the tab returns after a hide of 15 seconds or more', () => {
    renderHook(() => usePageFreshness())
    act(() => setVisibility('hidden'))
    act(() => {
      vi.advanceTimersByTime(15_000)
    })
    act(() => setVisibility('visible'))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('does not refresh after a 2-second hide', () => {
    renderHook(() => usePageFreshness())
    act(() => setVisibility('hidden'))
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    act(() => setVisibility('visible'))
    expect(refresh).not.toHaveBeenCalled()
  })

  it('refreshes when the browser comes back online', () => {
    renderHook(() => usePageFreshness())
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('refreshes once for a burst of triggers', () => {
    renderHook(() => usePageFreshness())
    act(() => setVisibility('hidden'))
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    act(() => setVisibility('visible'))
    act(() => {
      window.dispatchEvent(new Event('online'))
      window.dispatchEvent(new Event('online'))
    })
    expect(refresh).toHaveBeenCalledTimes(1)
    act(() => {
      vi.advanceTimersByTime(5_000)
      window.dispatchEvent(new Event('online'))
    })
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('two mounted copies of the hook still refresh once', () => {
    renderHook(() => usePageFreshness())
    renderHook(() => usePageFreshness())
    act(() => setVisibility('hidden'))
    act(() => {
      vi.advanceTimersByTime(30_000)
    })
    act(() => setVisibility('visible'))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('refreshes on a rejoin of a channel but not on its first subscribe', () => {
    const { result } = renderHook(() => usePageFreshness())
    act(() => result.current.onChannelStatus('grid', 'SUBSCRIBED'))
    expect(refresh).not.toHaveBeenCalled()
    act(() => result.current.onChannelStatus('grid', 'CLOSED'))
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    act(() => result.current.onChannelStatus('grid', 'SUBSCRIBED'))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('a different channel subscribing for the first time is not a rejoin', () => {
    const { result } = renderHook(() => usePageFreshness())
    act(() => result.current.onChannelStatus('a', 'SUBSCRIBED'))
    act(() => result.current.onChannelStatus('b', 'SUBSCRIBED'))
    expect(refresh).not.toHaveBeenCalled()
  })

  it('a channel torn down and opened again by the component is a first subscribe', () => {
    const { result } = renderHook(() => usePageFreshness())
    act(() => result.current.onChannelStatus('a', 'SUBSCRIBED'))
    act(() => result.current.forgetChannel('a'))
    act(() => result.current.onChannelStatus('a', 'SUBSCRIBED'))
    expect(refresh).not.toHaveBeenCalled()
  })

  it('stops listening when unmounted', () => {
    const { unmount } = renderHook(() => usePageFreshness())
    unmount()
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(refresh).not.toHaveBeenCalled()
  })
})
