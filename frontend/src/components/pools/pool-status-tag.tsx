import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { STEP_LABEL, type PoolStep } from '@/lib/pools/pool-step'

/** How each step looks: the same box on the pool page's strip. */
export const STEP_LOOK: Record<PoolStep, string> = {
  setup: 'border-dashed border-field text-ink-muted',
  accepting: 'border-ledger/40 bg-ledger-tint text-ledger',
  playing: 'border-ink text-ink',
  finished: 'border-rule bg-paper-shade text-ink-muted',
}

/** One pool-status vocabulary for the dashboard, org pages, and pool pages. */
export function PoolStatusTag({ step, className }: { step: PoolStep; className?: string }) {
  return (
    <Badge variant="outline" className={cn(STEP_LOOK[step], className)}>
      {STEP_LABEL[step]}
    </Badge>
  )
}
