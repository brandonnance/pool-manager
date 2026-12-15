import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SITE_NAME } from '@/lib/site'
import { GRID_BLANK, GRID_BOX, GRID_FRAME, GRID_YOURS, LETTERS, SWIPE, logoDataUri, viewBoxOf } from '../logo-art'
import { GridMark, Wordmark } from '../wordmark'

describe('the logo', () => {
  it('is read out as the product name', () => {
    render(<Wordmark />)
    expect(screen.getByRole('img', { name: SITE_NAME })).toBeInTheDocument()
  })

  it('draws one shape per letter of the product name', () => {
    // A rename has to redraw the letters, not only change SITE_NAME.
    const { container } = render(<Wordmark />)
    expect(container.innerHTML).toContain(LETTERS)
    const counters = { D: 1, R: 1, B: 2, A: 1 } as Record<string, number>
    const shapes = [...SITE_NAME.toUpperCase()].reduce((n, ch) => n + 1 + (counters[ch] ?? 0), 0)
    expect(LETTERS.match(/M/g)).toHaveLength(shapes)
  })

  it('keeps the small mark decorative', () => {
    const { container } = render(<GridMark />)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('the browser-tab icon', () => {
  it('is the same grid as the logo', () => {
    const icon = readFileSync(join(__dirname, '../../../app/icon.svg'), 'utf8')
    expect(icon).toContain(`viewBox="${viewBoxOf(GRID_BOX)}"`)
    expect(icon).toContain(`rx="${GRID_FRAME.rx}"`)
    expect(icon).toContain(GRID_BLANK)
    expect(icon).toContain(GRID_YOURS)
  })
})

describe('logoDataUri', () => {
  const colors = { ink: '#111111', paper: '#ffffff', yellow: '#ffff00', green: '#00aa00' }
  const svg = (part: 'lockup' | 'grid') => decodeURIComponent(logoDataUri(part, colors).replace('data:image/svg+xml,', ''))

  it('gives the whole logo in the colors asked for', () => {
    expect(svg('lockup')).toContain(LETTERS)
    expect(svg('lockup')).toContain(SWIPE)
    for (const c of Object.values(colors)) expect(svg('lockup')).toContain(c)
  })

  it('gives the grid alone', () => {
    expect(svg('grid')).toContain(GRID_YOURS)
    expect(svg('grid')).not.toContain(LETTERS)
  })
})
