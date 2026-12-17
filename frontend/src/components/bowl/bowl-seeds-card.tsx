'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { seedsComplete } from '@/lib/bowl/bracket'
import { playoffTeams } from '@/lib/bowl/settings'
import { asSeeds, type BowlGameRow, type BowlPoolRow } from '@/lib/bowl/sync'

interface Props {
  bowlPool: BowlPoolRow
  games: BowlGameRow[]
  entryCount: number
}

const NUMBERS = Array.from({ length: 12 }, (_, i) => i + 1)

async function postJson(body: unknown): Promise<{ ok: boolean; data: { error?: string; synced?: boolean } }> {
  const res = await fetch('/api/bowl/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, data }
}

/** The 12 playoff seeds: pick a team for each, save, then confirm. Read-only once entries exist. */
export function BowlSeedsCard({ bowlPool, games, entryCount }: Props) {
  const router = useRouter()
  const saved = asSeeds(bowlPool.playoff_seeds)
  const teams = playoffTeams(bowlPool, games).sort((a, b) => a.name.localeCompare(b.name))
  const [picks, setPicks] = useState<Record<number, string>>(
    () => Object.fromEntries(NUMBERS.filter(n => saved[n]).map(n => [n, saved[n]!.id])),
  )
  const [busy, setBusy] = useState<'save' | 'confirm' | null>(null)

  const readOnly = entryCount > 0 || bowlPool.entries_open
  const savedComplete = seedsComplete(saved)
  const chosen = NUMBERS.map(n => picks[n]).filter(Boolean)
  const complete = chosen.length === 12
  const duplicate = new Set(chosen).size !== chosen.length
  const dirty = NUMBERS.some(n => (picks[n] ?? '') !== (saved[n]?.id ?? ''))

  const run = async (kind: 'save' | 'confirm', body: Record<string, unknown>, success: string) => {
    setBusy(kind)
    try {
      const { ok, data } = await postJson({ bowlPoolId: bowlPool.id, ...body })
      if (!ok) throw new Error(data.error ?? 'Could not update the seeds')
      toast.success(kind === 'save' && data.synced === false ? 'Seeds saved. Press Check scores now to match the playoff games again.' : success)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update the seeds')
    } finally {
      router.refresh()
      setBusy(null)
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-0">
        <CardTitle className="text-base">Playoff seeds</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {teams.length === 0 ? (
          <p className="text-sm text-ink-muted">ESPN hasn&apos;t posted the playoff field yet.</p>
        ) : (
          <>
            <p className="text-sm">
              {!savedComplete
                ? <span className="text-ink-muted">Choose a team for each seed, then save.</span>
                : bowlPool.seeds_confirmed
                  ? <span className="font-semibold">Seeds confirmed.</span>
                  : <span className="text-ink-muted">Check the field, then confirm the seeds.</span>}
            </p>
            {readOnly && (
              <p className="text-sm text-ink-muted">
                {entryCount > 0 ? 'Seeds are locked once entries are in.' : 'Close entries to change the seeds.'}
              </p>
            )}
            {savedComplete && !bowlPool.seeds_confirmed && (
              <p className="text-sm text-ink-muted">Until you confirm, the next check replaces these with ESPN&apos;s seeds.</p>
            )}
            <ul className="border-t border-rule">
              {NUMBERS.map(n => (
                <li key={n} className="flex items-center gap-3 border-b border-rule py-1">
                  <span className="w-16 shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums">Seed {n}</span>
                  <Select
                    value={picks[n] ?? ''}
                    onValueChange={v => setPicks(p => ({ ...p, [n]: v }))}
                    disabled={readOnly || busy !== null}
                  >
                    <SelectTrigger className="min-w-0 w-full max-w-sm" aria-label={`Team for seed ${n}`}>
                      <SelectValue placeholder="Choose a team" />
                    </SelectTrigger>
                    <SelectContent>
                      {teams.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </li>
              ))}
            </ul>
            {duplicate && (
              <p className="text-sm font-semibold text-stamp" role="alert">Each team can only hold one seed.</p>
            )}
            {!readOnly && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={busy !== null || !complete || duplicate || !dirty}
                  onClick={() => run('save', {
                    action: 'set_seeds',
                    seeds: Object.fromEntries(NUMBERS.map(n => [String(n), picks[n]])),
                  }, 'Seeds saved')}
                >
                  {busy === 'save' && <Loader2 className="size-4 animate-spin" />}
                  Save seeds
                </Button>
                <Button
                  disabled={busy !== null || dirty || !savedComplete || bowlPool.seeds_confirmed}
                  onClick={() => run('confirm', {
                    action: 'confirm_seeds',
                    seeds: Object.fromEntries(NUMBERS.map(n => [String(n), saved[n]?.id])),
                  }, 'Seeds confirmed')}
                >
                  {busy === 'confirm' && <Loader2 className="size-4 animate-spin" />}
                  Confirm seeds
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
