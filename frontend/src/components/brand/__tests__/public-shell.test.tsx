import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PublicShell } from '../public-shell'

const FLUID = 'max-w-[var(--shell-max,64rem)]'
const WIDE_RULE = 'has-[[data-shell-wide]]:[--shell-max:none]'

// jsdom cannot evaluate :has(), so these check the classes; the rendered widths are checked in a browser.
const parts = (container: HTMLElement) => ({
  root: container.firstElementChild as HTMLElement,
  masthead: screen.getByRole('banner').firstElementChild as HTMLElement,
  main: screen.getByRole('main'),
})

describe('PublicShell widths', () => {
  it('fluid: masthead and main share the 64rem-or-full-width container', () => {
    const { container } = render(<PublicShell title="Office Pool" width="fluid">board</PublicShell>)
    const { masthead, main } = parts(container)
    expect(masthead).toHaveClass(FLUID, 'mx-auto', 'w-full')
    expect(main).toHaveClass(FLUID, 'mx-auto', 'w-full')
    expect(masthead).not.toHaveClass('max-w-5xl', 'max-w-7xl')
  })

  it('fluid: the root lifts the cap while something inside carries data-shell-wide', () => {
    const { container } = render(<PublicShell title="Office Pool" width="fluid">board</PublicShell>)
    expect(parts(container).root).toHaveClass(WIDE_RULE)
  })

  it('the default width is unchanged: max-w-5xl and no wide rule', () => {
    const { container } = render(<PublicShell title="Office Pool">grid</PublicShell>)
    const { root, masthead, main } = parts(container)
    expect(masthead).toHaveClass('max-w-5xl')
    expect(main).toHaveClass('max-w-5xl')
    expect(main).not.toHaveClass(FLUID)
    expect(root.className).toBe('flex min-h-dvh flex-col bg-desk')
  })

  it('xl is unchanged: max-w-7xl', () => {
    render(<PublicShell title="Office Pool" width="xl">sheet</PublicShell>)
    expect(screen.getByRole('main')).toHaveClass('max-w-7xl')
  })
})
