import { cn } from '@/lib/utils'
import { STEP_LABEL, type PoolStep } from '@/lib/pools/pool-step'

/** A cell of the grid, filled in as the pool moves along. */
const MARK: Record<PoolStep, string> = {
  setup: 'border-dashed border-field',
  accepting: 'border-ledger bg-ledger',
  playing: 'border-ink bg-ink',
  finished: 'border-rule-strong bg-rule',
}

/**
 * One pool-status vocabulary for the lists: the dashboard, the home page and the org pages. Words with a
 * mark and no box, because in these lists a box is a button.
 */
export function PoolStatusTag({ step, className }: { step: PoolStep; className?: string }) {
  const past = step === 'setup' || step === 'finished'
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-sm font-medium', past ? 'text-ink-muted' : 'text-ink', className)}>
      <span aria-hidden="true" className={cn('size-2.5 shrink-0 border', MARK[step])} />
      {STEP_LABEL[step]}
    </span>
  )
}
