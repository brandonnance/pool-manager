'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { RefreshCw, Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { POOL_TIMEZONE } from '@/lib/desperation/schedule'
import { ENTRIES_LOCKED_ERROR } from '@/lib/bowl/settings'
import { SLOTS } from '@/lib/bowl/bracket'
import { asTeam, type BowlGameRow, type BowlPoolRow } from '@/lib/bowl/sync'

interface Props {
  bowlPool: BowlPoolRow
  games: BowlGameRow[]
  entryCount: number
}

const fmtDayCT = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { timeZone: POOL_TIMEZONE, weekday: 'short', month: 'short', day: 'numeric' })

/** "Sat, Dec 12, 11:00 AM CT" */
function fmtCT(iso: string): string {
  const d = new Date(iso)
  const day = fmtDayCT(iso)
  const time = d.toLocaleTimeString('en-US', { timeZone: POOL_TIMEZONE, hour: 'numeric', minute: '2-digit' })
  return `${day}, ${time} CT`
}

const teamLabel = (j: BowlGameRow['home_team']) => asTeam(j)?.name ?? 'TBD'

async function postJson(url: string, body: unknown): Promise<{ ok: boolean; data: { error?: string } }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, data }
}

export function BowlGamesCard({ bowlPool, games, entryCount }: Props) {
  const router = useRouter()
  const [syncing, setSyncing] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)

  const bowls = games.filter(g => g.round === 'bowl')
  // Unknown or missing slots sort last.
  const slotOrder = (g: BowlGameRow) => {
    const i = SLOTS.indexOf(g.bracket_slot as (typeof SLOTS)[number])
    return i === -1 ? SLOTS.length : i
  }
  const playoff = games.filter(g => g.round !== 'bowl').sort((a, b) => slotOrder(a) - slotOrder(b))
  const locked = entryCount > 0
  const lockReason = ENTRIES_LOCKED_ERROR

  const sync = async () => {
    setSyncing(true)
    try {
      const { ok, data } = await postJson('/api/bowl/sync', { bowlPoolId: bowlPool.id })
      if (!ok) throw new Error(data.error ?? 'Sync failed')
      toast.success('Schedule updated from ESPN')
      router.refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Sync failed')
      router.refresh()
    } finally {
      setSyncing(false)
    }
  }

  const toggle = async (game: BowlGameRow, included: boolean) => {
    setTogglingId(game.id)
    try {
      const { ok, data } = await postJson('/api/bowl/settings', {
        bowlPoolId: bowlPool.id, action: 'set_included', gameId: game.id, included,
      })
      if (!ok) throw new Error(data.error ?? 'Could not update game')
      router.refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update game')
      router.refresh()
    } finally {
      setTogglingId(null)
    }
  }

  const row = (g: BowlGameRow, canToggle: boolean) => (
    <tr key={g.id} className="border-t border-rule align-top">
      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
        {!g.kickoff_at ? (
          <span className="text-ink-muted">Time TBD</span>
        ) : g.kickoff_tbd ? (
          <>{fmtDayCT(g.kickoff_at)} <span className="text-ink-muted">time TBD</span></>
        ) : (
          fmtCT(g.kickoff_at)
        )}
      </td>
      <td className="px-3 py-2 font-semibold">
        {g.name}
        {g.pending_change && (
          <span className="ml-2 inline-block rounded-sm border border-field bg-paper-shade px-1.5 py-0.5 text-xs font-semibold">
            Change pending
          </span>
        )}
      </td>
      <td className="px-3 py-2">{teamLabel(g.away_team)}</td>
      <td className="px-3 py-2">{teamLabel(g.home_team)}</td>
      <td className="whitespace-nowrap px-3 py-2 text-ink-muted">{g.odds_details ?? '—'}</td>
      <td className="px-1 py-0">
        {canToggle ? (
          <label
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center"
            title={locked ? lockReason : undefined}
          >
            <Checkbox
              checked={g.included}
              disabled={locked || togglingId === g.id}
              onCheckedChange={v => toggle(g, v === true)}
              aria-label={`Include ${g.name}`}
            />
          </label>
        ) : (
          <span className="block px-2 text-center text-ink-muted">In</span>
        )}
      </td>
    </tr>
  )

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle className="text-base">Schedule</CardTitle>
        <Button variant="outline" onClick={sync} disabled={syncing}>
          {syncing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          Sync from ESPN
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1 text-sm">
          <p>
            {bowlPool.lock_at
              ? <>Entries lock <span className="font-semibold">{fmtCT(bowlPool.lock_at)}</span>{!bowlPool.lock_at_override && ' (first included kickoff)'}.</>
              : <span className="text-ink-muted">Entries lock at the first included kickoff once the schedule is synced.</span>}
          </p>
          <p className="text-ink-muted">
            {bowlPool.last_synced_at ? `Last synced ${fmtCT(bowlPool.last_synced_at)}.` : 'Not synced yet.'}
          </p>
          {bowlPool.last_sync_error && (
            <p className="font-semibold text-stamp" role="alert">{bowlPool.last_sync_error}</p>
          )}
          {locked && <p className="text-ink-muted">{lockReason}</p>}
        </div>

        {games.length === 0 ? (
          <p className="text-sm text-ink-muted">No games yet. Press Sync from ESPN to load the postseason.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="bg-paper-shade text-xs font-semibold uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="px-3 py-2">Kickoff</th>
                  <th className="px-3 py-2">Game</th>
                  <th className="px-3 py-2">Away</th>
                  <th className="px-3 py-2">Home</th>
                  <th className="px-3 py-2">Line</th>
                  <th className="px-3 py-2 text-center">Include</th>
                </tr>
              </thead>
              <tbody>
                {bowls.map(g => row(g, true))}
                {playoff.map(g => row(g, false))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
