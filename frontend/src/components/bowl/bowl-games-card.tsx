'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { RefreshCw, Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { POOL_TIMEZONE } from '@/lib/desperation/schedule'
import { includeChange } from '@/lib/bowl/settings'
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

/** Kickoff in Central time, or what we know of it. Shared by the table and the phone list. */
function Kickoff({ game }: { game: BowlGameRow }) {
  if (!game.kickoff_at) return <span className="text-ink-muted">Time TBD</span>
  if (game.kickoff_tbd) return <>{fmtDayCT(game.kickoff_at)} <span className="text-ink-muted">time TBD</span></>
  return <>{fmtCT(game.kickoff_at)}</>
}

function PendingChange() {
  return (
    <span className="ml-2 inline-block rounded-sm border border-field bg-paper-shade px-1.5 py-0.5 text-xs font-semibold">
      Change pending
    </span>
  )
}

interface IncludeProps {
  game: BowlGameRow
  canToggle: boolean
  /** Why this box can't be changed right now, or null. */
  lockReason: string | null
  pending: boolean
  onToggle: (game: BowlGameRow, included: boolean) => void
}

/** The Include checkbox (44x44 tap area) for a bowl, or the "In" badge for a playoff row. */
function IncludeControl({ game, canToggle, lockReason, pending, onToggle }: IncludeProps) {
  if (!canToggle) return <span className="block px-2 text-center text-ink-muted">In</span>
  return (
    <label
      className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center"
      title={lockReason ?? undefined}
    >
      <Checkbox
        checked={game.included}
        disabled={lockReason !== null || pending}
        onCheckedChange={v => onToggle(game, v === true)}
        aria-label={`Include ${game.name}`}
      />
    </label>
  )
}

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
  // Same rule the settings route enforces, per row: what a click on this box would do, and whether it may.
  const now = new Date()
  const reasonFor = (g: BowlGameRow): string | null => {
    const change = includeChange({ pool: bowlPool, game: g, included: !g.included, entryCount, now })
    return change.allowed ? null : change.reason
  }
  // One line under the schedule when every bowl is stuck for the same reason (the lock).
  const bowlReasons = bowls.map(reasonFor)
  const lockReason = bowlReasons.length > 0 && bowlReasons.every(r => r !== null && r === bowlReasons[0]) ? bowlReasons[0] : null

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

  const include = (g: BowlGameRow, canToggle: boolean) => (
    <IncludeControl
      game={g}
      canToggle={canToggle}
      lockReason={canToggle ? reasonFor(g) : null}
      pending={togglingId === g.id}
      onToggle={toggle}
    />
  )

  // One list of rows feeds both layouts: a table from md up, stacked rows below.
  const rows = [...bowls.map(g => ({ g, canToggle: true })), ...playoff.map(g => ({ g, canToggle: false }))]

  const tableRow = ({ g, canToggle }: (typeof rows)[number]) => (
    <tr key={g.id} className="border-t border-rule align-top">
      <td className="whitespace-nowrap px-3 py-2 tabular-nums"><Kickoff game={g} /></td>
      <td className="px-3 py-2 font-semibold">
        {g.name}
        {g.pending_change && <PendingChange />}
      </td>
      <td className="px-3 py-2">{teamLabel(g.away_team)}</td>
      <td className="px-3 py-2">{teamLabel(g.home_team)}</td>
      <td className="whitespace-nowrap px-3 py-2 text-ink-muted">{g.odds_details ?? '—'}</td>
      <td className="px-1 py-0">{include(g, canToggle)}</td>
    </tr>
  )

  const listRow = ({ g, canToggle }: (typeof rows)[number]) => (
    <li key={g.id} className="py-1">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 font-semibold">
          {g.name}
          {g.pending_change && <PendingChange />}
        </p>
        <div className="shrink-0">{include(g, canToggle)}</div>
      </div>
      <p className="tabular-nums"><Kickoff game={g} /></p>
      <p className="text-ink-muted">
        {teamLabel(g.away_team)} at {teamLabel(g.home_team)}
        {g.odds_details && <> · {g.odds_details}</>}
      </p>
    </li>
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
          {lockReason && <p className="text-ink-muted">{lockReason}</p>}
        </div>

        {games.length === 0 ? (
          <p className="text-sm text-ink-muted">No games yet. Press Sync from ESPN to load the postseason.</p>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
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
                <tbody>{rows.map(tableRow)}</tbody>
              </table>
            </div>
            <ul className="divide-y divide-rule border-y border-rule text-sm md:hidden">{rows.map(listRow)}</ul>
          </>
        )}
      </CardContent>
    </Card>
  )
}
