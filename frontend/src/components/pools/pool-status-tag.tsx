import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const LABELS: Record<string, string> = {
  draft: 'Draft',
  open: 'Accepting entries',
  locked: 'In progress',
  completed: 'Completed',
}

const STYLES: Record<string, string> = {
  draft: 'border-dashed border-field text-ink-muted',
  open: 'border-ledger/40 bg-ledger-tint text-ledger',
  locked: 'border-ink text-ink',
  completed: 'border-rule bg-paper-shade text-ink-muted',
}

/**
 * One pool-status vocabulary for the dashboard, org pages, and pool pages. `label`, when given,
 * replaces the words (a pool type whose real state is not its generic status); the look still
 * follows `status`.
 */
export function PoolStatusTag({ status, className, label }: { status: string; className?: string; label?: string }) {
  return (
    <Badge variant="outline" className={cn(STYLES[status], className)}>
      {label ?? LABELS[status] ?? status}
    </Badge>
  )
}
