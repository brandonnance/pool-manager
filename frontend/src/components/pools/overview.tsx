'use client'

import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { Need } from '@/lib/pools/needs-you'

/** The Overview tab: what to act on and who is ahead, then the link and the figures. One column on a phone. */
export function Overview({ main, side }: { main: ReactNode; side: ReactNode }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr] lg:items-start">
      <div className="min-w-0 space-y-6">{main}</div>
      <div className="min-w-0 space-y-6">{side}</div>
    </div>
  )
}

/** What waits for the commissioner (`lib/pools/needs-you.ts`), each line with the button that goes there. */
export function NeedsYou({ needs, onGo }: { needs: Need[]; onGo: (need: Need) => void }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Needs you</CardTitle></CardHeader>
      <CardContent className="text-sm">
        {needs.length === 0 ? (
          <p className="text-ink-muted">Nothing needs you right now.</p>
        ) : (
          <ul className="divide-y divide-rule border-y border-rule">
            {needs.map((need) => (
              <li key={need.text} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 break-words">{need.text}</span>
                <Button variant="outline" aria-label={`${need.action}: ${need.text}`} onClick={() => onGo(need)}>{need.action}</Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export interface TopRow {
  key: string
  /** "3" or "T3"; left out when the order means nothing yet */
  place?: string
  name: string
  badge?: string
  value?: ReactNode
}

interface TopListProps {
  title: string
  note?: string
  rows: TopRow[]
  /** How many show before "Show all" */
  limit?: number
  empty: string
  /** Under the list: a link to the full page */
  children?: ReactNode
}

export function TopList({ title, note, rows, limit = 5, empty, children }: TopListProps) {
  const [all, setAll] = useState(false)
  return (
    <section aria-label={title}>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{title}</CardTitle>
          {note && <p className="text-sm text-ink-muted">{note}</p>}
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {rows.length === 0 ? (
            <p className="text-ink-muted">{empty}</p>
          ) : (
            <ol className="divide-y divide-rule border-y border-rule">
              {(all ? rows : rows.slice(0, limit)).map((r) => (
                <li key={r.key} className="flex items-center justify-between gap-3 py-2">
                  <span className="flex min-w-0 items-center gap-2">
                    {r.place && <span className="w-7 shrink-0 tabular-nums text-ink-muted">{r.place}</span>}
                    <span className="min-w-0 break-words">{r.name}</span>
                    {r.badge && <Badge>{r.badge}</Badge>}
                  </span>
                  {r.value !== undefined && <span className="shrink-0 text-right font-semibold tabular-nums">{r.value}</span>}
                </li>
              ))}
            </ol>
          )}
          {rows.length > limit && (
            <Button variant="outline" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? `Show the top ${limit}` : `Show all ${rows.length}`}
            </Button>
          )}
          {children}
        </CardContent>
      </Card>
    </section>
  )
}

/** The pool's public page. The sentence says what people find there. */
export function ShareLink({ path, children }: { path: string | null; children: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + path)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Could not copy. Select the link and copy it by hand.')
    }
  }
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Share link</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {path ? (
          <>
            <p className="text-ink-muted">{children}</p>
            <p className="break-all font-semibold">{path}</p>
            <div className="flex gap-2 [&>*]:flex-1">
              <Button variant="outline" onClick={copy}>
                {copied ? <Check className="size-4 text-ledger" /> : <Copy className="size-4" />}
                {copied ? 'Copied' : 'Copy link'}
              </Button>
              {/* A new tab, so this page stays open behind it */}
              <Button asChild variant="outline">
                <a href={path} target="_blank" rel="noopener"><ExternalLink className="size-4" />Open</a>
              </Button>
            </div>
          </>
        ) : (
          <p className="text-ink-muted">This pool has no share link yet.</p>
        )}
      </CardContent>
    </Card>
  )
}

/** The three numbers a commissioner is asked about. */
export function Figures({ figures }: { figures: Array<[value: number, label: string]> }) {
  return (
    <Card>
      <CardContent>
        <dl className="grid grid-cols-3 gap-3 text-center">
          {figures.map(([value, label]) => (
            <div key={label} className="flex flex-col-reverse justify-end">
              <dt className="text-sm text-ink-muted">{label}</dt>
              <dd className="font-display text-3xl leading-none tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}
