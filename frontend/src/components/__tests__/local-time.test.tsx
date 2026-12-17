import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { LocalTime } from '../local-time'

const AT = '2026-12-12T02:30:00Z'
let root: Root | null = null
afterEach(() => { act(() => root?.unmount()); root = null; vi.restoreAllMocks() })

describe('LocalTime', () => {
  it('shows the viewer their own zone', () => {
    render(<LocalTime at={AT} />)
    const time = screen.getByText('Fri, Dec 11 at 8:30 PM CT') // the tests' viewer is in Chicago
    expect(time.tagName).toBe('TIME')
    expect(time).toHaveAttribute('datetime', AT)
  })

  it('the server writes Eastern, and the browser switches with no mismatch', async () => {
    const page = <p><LocalTime at={AT} as="dayAt" /></p>
    const html = renderToString(page)
    expect(html).toContain('Friday at 9:30 PM ET')
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onRecoverableError = vi.fn()
    const box = document.createElement('div')
    box.innerHTML = html
    await act(async () => { root = hydrateRoot(box, page, { onRecoverableError }) })
    expect(box.textContent).toBe('Friday at 8:30 PM CT')
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(errors).not.toHaveBeenCalled()
  })
})
