import { cn } from '@/lib/utils'

type StampTone = 'stamp' | 'ledger' | 'ink'

const toneColor: Record<StampTone, string> = {
  stamp: 'var(--stamp)',
  ledger: 'var(--ledger)',
  ink: 'var(--ink)',
}

/**
 * Rubber stamp for finality: NUMBERS LOCKED, FINAL, LOCKED, BUST, WINNER.
 * Red by default; ledger green only for a win. One per region (DESIGN.md, The Stamp Rule).
 */
export function Stamp({
  children,
  tone = 'stamp',
  tilt = -3,
  className,
}: {
  children: React.ReactNode
  tone?: StampTone
  tilt?: number
  className?: string
}) {
  return (
    <span
      className={cn('stamp text-base', className)}
      style={{ '--stamp-ink': toneColor[tone], '--stamp-tilt': `${tilt}deg` } as React.CSSProperties}
    >
      {children}
    </span>
  )
}
