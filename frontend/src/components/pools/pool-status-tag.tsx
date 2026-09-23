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

/** One pool-status vocabulary for the dashboard, org pages, and pool pages. */
export function PoolStatusTag({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn(STYLES[status], className)}>
      {LABELS[status] ?? status}
    </Badge>
  )
}
