'use client'

import { Fragment, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { LocalTime } from '@/components/local-time'
import { POOL_STEPS, STEP_LABEL, type PoolStep } from '@/lib/pools/pool-step'
import { DONE, runStatusAction, type StatusTarget } from '@/lib/pools/status-actions'
import type { StatusAction, StatusText, StatusView } from '@/lib/pools/status-view'
import { cn } from '@/lib/utils'

/** The box around the current step. In a list the step has no box (`PoolStatusTag`). */
const STEP_LOOK: Record<PoolStep, string> = {
  setup: 'border-dashed border-field text-ink-muted',
  accepting: 'border-ledger/40 bg-ledger-tint text-ledger',
  playing: 'border-ink text-ink',
  finished: 'border-rule bg-paper-shade text-ink-muted',
}

interface Props {
  step: PoolStep
  /** For the commissioner only: what stands, what is next, and the buttons. A member sees the steps. */
  manage?: { view: StatusView; target: StatusTarget }
}

/** Where a pool is in its life, the same on every pool type: under the pool's name on its page. */
export function PoolStatusStrip({ step, manage }: Props) {
  const at = POOL_STEPS.indexOf(step)
  return (
    <div>
      <ol aria-label="Pool status" className="grid grid-cols-[1fr_1.25fr_1.15fr_1fr] sm:grid-cols-4">
        {POOL_STEPS.map((s, i) => (
          <li
            key={s}
            aria-current={i === at ? 'step' : undefined}
            className={cn(
              'border-t-[3px] pr-2 pt-2 text-[0.8125rem] leading-tight text-ink-muted sm:text-sm',
              i <= at ? 'border-ledger' : 'border-rule',
            )}
          >
            <span className={cn(i === at && 'inline-block rounded-sm border px-1.5 py-0.5 font-bold', i === at && STEP_LOOK[s], i === at && s !== 'accepting' && 'text-ink')}>
              {STEP_LABEL[s]}
            </span>
          </li>
        ))}
      </ol>
      {manage && <Manage {...manage} />}
    </div>
  )
}

function Manage({ view, target }: { view: StatusView; target: StatusTarget }) {
  const router = useRouter()
  const [asking, setAsking] = useState<StatusAction | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast second tap; this does not
  const running = useRef(false)

  const run = async (action: StatusAction) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await runStatusAction(action.kind, target)
      toast.success(DONE[action.kind])
      setAsking(null)
    } catch (e) {
      const message = e instanceof Error ? e.message : 'That did not go through. Try again.'
      if (action.confirm === null) toast.error(message)
      else setError(message)
    } finally {
      running.current = false
      setBusy(false)
      // Also after a refusal: the page may be older than what the server knows
      router.refresh()
    }
  }
  const press = (action: StatusAction) => {
    setError(null)
    if (action.confirm === null) void run(action)
    else setAsking(action)
  }

  const { main, alt } = view
  return (
    <>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0 text-sm">
          <p className="font-bold text-ink"><Line text={view.now} /></p>
          <p className="mt-0.5 text-ink-muted"><Line text={view.next} /></p>
        </div>
        {(main || alt) && (
          <div className="flex shrink-0 flex-wrap gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
            {alt && <Button variant="outline" disabled={busy} onClick={() => press(alt)}>{alt.label}</Button>}
            {main && (main.kind === 'link'
              ? <Button asChild><Link href={main.href}>{main.label}</Link></Button>
              : <Button disabled={busy || main.disabled} onClick={() => press(main)}>{main.label}</Button>)}
          </div>
        )}
      </div>
      {view.blockers.length > 0 && (
        <ul aria-label="Before you can go on" className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink">
          {view.blockers.map((b) => <li key={b}>{b}</li>)}
        </ul>
      )}
      <AlertDialog open={asking !== null} onOpenChange={(open) => { if (!open && !busy) setAsking(null) }}>
        {asking && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{asking.label}?</AlertDialogTitle>
              <AlertDialogDescription>{asking.confirm}</AlertDialogDescription>
            </AlertDialogHeader>
            {error && <p role="alert" className="text-sm font-semibold text-stamp">{error}</p>}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
              <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); void run(asking) }}>
                {busy && <Loader2 className="size-4 animate-spin" />}
                {asking.label}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </>
  )
}

function Line({ text }: { text: StatusText }) {
  return text.map((p, i) => <Fragment key={i}>{typeof p === 'string' ? p : <LocalTime at={p.at} />}</Fragment>)
}
