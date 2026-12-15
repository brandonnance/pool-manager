import { cn } from '@/lib/utils'
import { SITE_NAME } from '@/lib/site'
import { GRID_BLANK, GRID_BOX, GRID_FRAME, GRID_YOURS, LETTERS, LOCKUP_BOX, SWIPE, viewBoxOf } from './logo-art'

/** The product name as text. Spelled once, as `SITE_NAME` in lib/site.ts (emails use it too). */
export const BRAND_NAME = SITE_NAME

function GridShapes() {
  return (
    <>
      <rect {...GRID_FRAME} fill="currentColor" />
      <path d={GRID_BLANK} fill="var(--paper)" />
      <path d={GRID_YOURS} fill="var(--hl-yellow)" />
    </>
  )
}

/**
 * A 2×2 corner of a squares sheet with one square highlighted —
 * "your square", the thing every pool comes down to.
 */
export function GridMark({ className }: { className?: string }) {
  return (
    <svg viewBox={viewBoxOf(GRID_BOX)} aria-hidden="true" className={cn('size-5 shrink-0', className)}>
      <GridShapes />
    </svg>
  )
}

/** The logo: grid, name and marker swipe. Sized by height; the width follows. */
export function Wordmark({ size = 'md', className }: { size?: 'md' | 'lg'; className?: string }) {
  return (
    <svg
      viewBox={viewBoxOf(LOCKUP_BOX)}
      role="img"
      aria-label={BRAND_NAME}
      className={cn('w-auto shrink-0 text-ink', size === 'lg' ? 'h-14 sm:h-16' : 'h-7 sm:h-8', className)}
    >
      <GridShapes />
      <path d={LETTERS} fill="currentColor" fillRule="evenodd" />
      <path d={SWIPE} fill="var(--ledger)" />
    </svg>
  )
}
