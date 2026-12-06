import { useEffect, useRef } from 'react'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { SheetProgress } from '@/lib/bowl/sheet-view'

/**
 * Pinned to the bottom of the screen: how far along the sheet is, and the one next step.
 * A `banner` (a refusal or failure from Submit) sits on top of it, inside the same bar.
 * While mounted it pads the page by its own height (safe-area inset included), so the
 * last game and the footer can always scroll clear of it, and focus never hides under it.
 */
export function EntryProgressBar({
  progress,
  saved,
  submitting = false,
  showSavedNote = true,
  submitLabel = { idle: 'Submit entry', busy: 'Submitting…', ready: 'ready to submit' },
  banner,
  onNext,
  onSubmit,
}: {
  progress: SheetProgress
  /** False when this browser refused to store the draft. */
  saved: boolean
  /** An entry is on its way: Submit reads "Submitting…" and can't be pressed again. */
  submitting?: boolean
  /** False when nothing is kept on this device (editing a saved entry): the save note is left out. */
  showSavedNote?: boolean
  /** The button's words while idle and while the request is out, and the progress note once the sheet is complete. */
  submitLabel?: { idle: string; busy: string; ready: string }
  banner?: React.ReactNode
  onNext: () => void
  onSubmit: () => void
}) {
  const barRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const { body, documentElement: root } = document
    const before = { pad: body.style.paddingBottom, scroll: root.style.scrollPaddingBottom }
    const fit = () => {
      const h = `${bar.offsetHeight}px`
      body.style.paddingBottom = h
      root.style.scrollPaddingBottom = h
    }
    fit()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    observer?.observe(bar)
    return () => {
      observer?.disconnect()
      body.style.paddingBottom = before.pad
      root.style.scrollPaddingBottom = before.scroll
    }
  }, [])

  const { picked, total, detail, complete } = progress
  const pct = total > 0 ? Math.round((100 * picked) / total) : 0

  return (
    <div
      ref={barRef}
      role="region"
      aria-label="Entry progress"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-rule-strong bg-paper pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_-8px_rgb(26_31_28/0.25)]"
    >
      {banner}
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5 sm:px-6">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold leading-snug">
            <span className="tabular-nums">{picked} of {total} picked</span>{' '}
            <span className="text-xs font-normal text-ink-muted">
              <span className="tabular-nums">· {complete ? submitLabel.ready : detail}</span>{' '}
              {showSavedNote && (
                <span className="whitespace-nowrap">· {saved ? 'saved on this device' : "couldn't save on this device"}</span>
              )}
            </span>
          </p>
          <div aria-hidden="true" className="mt-1 h-1.5 border border-rule bg-paper-shade">
            <div
              className="h-full bg-ledger transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
        {complete ? (
          <Button type="button" onClick={onSubmit} disabled={submitting}>
            {submitting ? submitLabel.busy : submitLabel.idle}
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={onNext}>Next unpicked</Button>
        )}
      </div>
    </div>
  )
}

/**
 * What went wrong with the last Submit, on top of the bar: an alert icon, the message, and
 * an optional action (Reload). Give it a new `key` per attempt so a repeated message is
 * announced again.
 */
export function BarNotice({ message, action }: { message: string; action?: React.ReactNode }) {
  return (
    <div role="alert" className="border-b border-rule">
      <div className="mx-auto flex max-w-7xl items-center gap-2.5 px-4 py-2 sm:px-6">
        <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-stamp" />
        <p className="min-w-0 flex-1 text-sm">{message}</p>
        {action}
      </div>
    </div>
  )
}
