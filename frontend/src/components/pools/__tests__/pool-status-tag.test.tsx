import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PoolStatusTag } from '../pool-status-tag'
import { POOL_STEPS, STEP_LABEL } from '@/lib/pools/pool-step'

describe('PoolStatusTag', () => {
  it('is words with a mark, never a box: only what can be pressed has an outline', () => {
    for (const step of POOL_STEPS) {
      const { unmount } = render(<PoolStatusTag step={step} />)
      const tag = screen.getByText(STEP_LABEL[step])
      expect(tag.className).not.toMatch(/\b(border|bg-|rounded)/)
      expect(tag.firstElementChild).toHaveAttribute('aria-hidden', 'true')
      unmount()
    }
  })

  it('marks each step its own way', () => {
    const marks = POOL_STEPS.map((step) => {
      const { unmount } = render(<PoolStatusTag step={step} />)
      const mark = screen.getByText(STEP_LABEL[step]).firstElementChild!.className
      unmount()
      return mark
    })
    expect(new Set(marks).size).toBe(POOL_STEPS.length)
  })
})
