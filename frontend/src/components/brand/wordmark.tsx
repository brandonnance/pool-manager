import { cn } from '@/lib/utils'
import { SITE_NAME } from '@/lib/site'

/** The product name in the chrome. Spelled once, as `SITE_NAME` in lib/site.ts (emails use it too). */
export const BRAND_NAME = SITE_NAME

/**
 * A 2×2 corner of a squares sheet with one square highlighted —
 * "your square", the thing every pool comes down to.
 */
export function GridMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={cn('size-5 shrink-0', className)}>
      <rect x="0.75" y="0.75" width="18.5" height="18.5" rx="1.5" fill="var(--paper)" stroke="currentColor" strokeWidth="1.5" />
      <rect x="10.5" y="10.5" width="7.5" height="7.5" fill="var(--hl-yellow)" />
      <path d="M10 1v18M1 10h18" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

export function Wordmark({ size = 'md', className }: { size?: 'md' | 'lg'; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-ink', className)}>
      <GridMark className={size === 'lg' ? 'size-6' : undefined} />
      <span
        className={cn(
          'font-display leading-none uppercase tracking-[0.04em]',
          size === 'lg' ? 'text-[2.1rem]' : 'text-[1.6rem]'
        )}
      >
        {BRAND_NAME}
      </span>
    </span>
  )
}
