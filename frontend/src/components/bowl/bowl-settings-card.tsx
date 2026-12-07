'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Copy, ExternalLink, Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { ENTRY_STATE_LABEL, entryState, openEntriesBlockers } from '@/lib/bowl/entry-rules'
import type { BowlGameRow, BowlPoolRow } from '@/lib/bowl/sync'

interface Props {
  bowlPool: BowlPoolRow
  games: BowlGameRow[]
  poolStatus: string
  entryCount: number
  /** Left out: nothing to finish yet. `open`: the games still open once the championship is done but the pool is not over. */
  finish?: { over: boolean; headline: string | null; detail: string | null; open: string[] }
}

async function postJson(body: unknown): Promise<{ ok: boolean; data: { error?: string; blockers?: string[] } }> {
  const res = await fetch('/api/bowl/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, data }
}

/** Public link, entries open/close, allow-edits toggle, entry count. */
export function BowlSettingsCard({ bowlPool, games, poolStatus, entryCount, finish = { over: false, headline: null, detail: null, open: [] } }: Props) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [finishing, setFinishing] = useState(false)

  const now = new Date()
  const state = entryState(bowlPool, poolStatus, now)
  const blockers = openEntriesBlockers(bowlPool, games, now)
  const path = `/bowls/${bowlPool.public_slug}`
  const finished = poolStatus === 'completed'
  const accepting = bowlPool.entries_open && state !== 'locked'

  const act = async (body: Record<string, unknown>) => {
    setBusy(true)
    try {
      const { ok, data } = await postJson({ bowlPoolId: bowlPool.id, ...body })
      if (!ok) throw new Error(data.error ?? 'Could not update settings')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update settings')
    } finally {
      router.refresh()
      setBusy(false)
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + path)
      toast.success('Link copied')
    } catch {
      toast.error('Could not copy. Select the link and copy it by hand.')
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-0">
        <CardTitle className="text-base">Settings</CardTitle>
      </CardHeader>
      <CardContent className="divide-y divide-rule text-sm [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">{state === 'locked' ? 'Leaderboard link' : 'Public link'}</p>
          {/* On a phone the link has its own line and the two buttons share the next one, equal width;
              from sm up all three sit on one line. */}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <span className="min-w-0 break-all font-semibold">{path}</span>
            <div className="flex gap-2">
              {/* A new tab, so the commissioner's page stays open behind it. */}
              <Button asChild variant="outline" className="flex-1 sm:flex-none">
                <a href={path} target="_blank" rel="noopener">
                  <ExternalLink className="size-4" />
                  {state === 'locked' ? 'Open leaderboard' : 'Open sheet'}
                </a>
              </Button>
              <Button variant="outline" className="flex-1 sm:flex-none" onClick={copy}>
                <Copy className="size-4" />
                Copy link
              </Button>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Entries</p>
          <p>
            <span className="font-semibold">{finished ? 'Final' : ENTRY_STATE_LABEL[state]}</span>
            <span className="text-ink-muted"> · {entryCount} {entryCount === 1 ? 'entry' : 'entries'} so far</span>
          </p>
          {state !== 'locked' && (
            accepting ? (
              <Button variant="outline" disabled={busy} onClick={() => act({ action: 'close_entries' })}>
                {busy && <Loader2 className="size-4 animate-spin" />}
                Close entries
              </Button>
            ) : (
              <>
                {blockers.length > 0 && (
                  <ul className="list-disc space-y-1 pl-5">
                    {blockers.map(b => <li key={b}>{b}</li>)}
                  </ul>
                )}
                <Button disabled={busy || blockers.length > 0} onClick={() => act({ action: 'open_entries' })}>
                  {busy && <Loader2 className="size-4 animate-spin" />}
                  Open entries
                </Button>
              </>
            )
          )}
        </div>

        {!finish.over && finish.open.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Result</p>
            <p>Not over yet. Still open: {finish.open.join(', ')}.</p>
          </div>
        )}

        {finish.over && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Result</p>
            {finish.headline ? (
              <>
                <p className="font-semibold">{finish.headline}</p>
                {finish.detail && <p className="text-ink-muted">{finish.detail}</p>}
              </>
            ) : entryCount === 0 ? (
              <p>No entries were in when picks locked.</p>
            ) : !finished ? (
              <p>The winner could not be read just now. Reload this page before you finish the pool.</p>
            ) : null}
            {finished ? (
              <p className="text-ink-muted">Finished.</p>
            ) : (
              <>
                <p className="text-ink-muted">Marks the pool finished so it can be archived. Scores stop updating from ESPN.</p>
                <Button variant="outline" disabled={busy} onClick={() => setFinishing(true)}>Finish the pool</Button>
              </>
            )}
          </div>
        )}

        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
          <span>
            Let people change their picks until the lock
            <span className="mt-0.5 block text-sm font-normal text-ink-muted">
              Off: an entry is final once submitted. A game whose teams change can always be re-picked.
            </span>
          </span>
          <Switch
            checked={bowlPool.allow_edits}
            disabled={busy}
            onCheckedChange={v => act({ action: 'set_allow_edits', value: v })}
          />
        </label>
      </CardContent>
      <AlertDialog open={finishing} onOpenChange={open => { if (!open && !busy) setFinishing(false) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Finish the pool?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. Scores stop updating from ESPN, so wait until the final score is right.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={e => { e.preventDefault(); void act({ action: 'finish_pool' }).then(() => setFinishing(false)) }}
            >
              {busy && <Loader2 className="size-4 animate-spin" />}
              Finish the pool
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
