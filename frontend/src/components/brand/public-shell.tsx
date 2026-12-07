import { cn } from '@/lib/utils'
import { BRAND_NAME, GridMark } from './wordmark'

/** Section head on a sheet ("The grid", "Standings"): League Gothic headline. */
export const sheetHeadingClass = 'font-display text-[1.9rem] font-normal leading-none tracking-[0.02em]'

/**
 * The sheet a player lands on from a group text: pad binding, the pool's
 * masthead (format kicker + name, finality stamps on the right), then content.
 */
const WIDTHS = {
  md: 'max-w-4xl',
  lg: 'max-w-5xl',
  xl: 'max-w-7xl',
  /** 64rem, or the window's full width while something inside carries `data-shell-wide` (see FLUID_WIDE). */
  fluid: 'max-w-[var(--shell-max,64rem)]',
} as const

/** On a `fluid` shell only: any descendant with `data-shell-wide` lifts the 64rem cap (the Bowl Buster board sets it while its full-sheet tab shows). */
const FLUID_WIDE = 'has-[[data-shell-wide]]:[--shell-max:none]'

export function PublicShell({
  kicker,
  title,
  subtitle,
  aside,
  width = 'lg',
  children,
  className,
}: {
  kicker?: React.ReactNode
  title: React.ReactNode
  subtitle?: React.ReactNode
  aside?: React.ReactNode
  width?: keyof typeof WIDTHS
  children: React.ReactNode
  className?: string
}) {
  const container = cn('mx-auto w-full px-4 sm:px-6', WIDTHS[width])
  return (
    <div className={cn('flex min-h-dvh flex-col bg-desk', width === 'fluid' && FLUID_WIDE)}>
      <div className="pad-binding" />
      <header className="border-b-4 border-double border-ink bg-paper">
        <div className={cn(container, 'flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-4 pt-5 sm:pb-5 sm:pt-7')}>
          <div className="min-w-0">
            {kicker && (
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">{kicker}</p>
            )}
            <h1 className="mt-1 font-display text-[clamp(2.25rem,8vw,3.5rem)] leading-[0.92] text-balance">{title}</h1>
            {subtitle && <p className="mt-2 text-ink-muted">{subtitle}</p>}
          </div>
          {aside && <div className="flex flex-wrap items-center gap-3 pb-1">{aside}</div>}
        </div>
      </header>
      <main className={cn(container, 'flex-1 space-y-6 py-6', className)}>{children}</main>
      <PublicFooter />
    </div>
  )
}

export function PublicFooter() {
  return (
    <footer className="mt-10 border-t border-rule">
      <div className="mx-auto flex max-w-5xl items-center justify-center gap-2 px-4 py-6 text-xs text-ink-muted">
        <GridMark className="size-4 text-ink-muted" />
        <span>Run on {BRAND_NAME}</span>
      </div>
    </footer>
  )
}
