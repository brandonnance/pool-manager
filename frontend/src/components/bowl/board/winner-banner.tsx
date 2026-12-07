import type { JSX } from 'react'

/**
 * The final result, above the board once the pool is over. One bordered sheet; the headline wears
 * a highlight. Names come from the entries, so they wrap anywhere rather than widen the page.
 */
export function WinnerBanner({ headline, detail }: { headline: string; detail: string | null }): JSX.Element {
  return (
    <section aria-label="Final result" className="rounded-md border border-rule bg-paper p-4 shadow-sheet sm:p-6">
      <p className="font-display text-[1.9rem] leading-tight tracking-[0.02em] [overflow-wrap:anywhere]">
        <span className="box-decoration-clone bg-hl-yellow px-1 [overflow-wrap:anywhere]">{headline}</span>
      </p>
      {detail && <p className="mt-2 text-ink-muted [overflow-wrap:anywhere]">{detail}</p>}
    </section>
  )
}
