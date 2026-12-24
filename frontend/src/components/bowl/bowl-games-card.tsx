'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { RefreshCw, Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { LocalTime, useViewerZone } from '@/components/local-time'
import { SlotMatchDialog, kickoffText } from './slot-match-dialog'
import { canUnmatch } from '@/lib/bowl/slot-match'
import { includeChange } from '@/lib/bowl/settings'
import { SLOTS, placeholderSlotLabel, type Slot, type TeamSnap } from '@/lib/bowl/bracket'
import { PLAYOFF_CANCEL_ERROR, TEAMS_NOT_KNOWN_ERROR, VOID_REASON_ERROR, seenOf } from '@/lib/bowl/game-actions'
import { asTeam, type BowlGameRow, type BowlPoolRow, type PendingChange } from '@/lib/bowl/sync'

interface Props {
  bowlPool: BowlPoolRow
  games: BowlGameRow[]
  entryCount: number
}

const LOCK_REASON_ID = 'bowl-games-lock-reason'

const teamLabel = (j: BowlGameRow['home_team']) => asTeam(j)?.name ?? 'TBD'

/** Kickoff in the viewer's time, or what we know of it. Shared by the table and the phone list. */
function Kickoff({ game }: { game: BowlGameRow }) {
  const timeZone = useViewerZone()
  if (!game.kickoff_at) return <span className="text-ink-muted">Time TBD</span>
  return <>{kickoffText(game.kickoff_at, game.kickoff_tbd, timeZone)}</>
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
  /** The element whose text says why the box is disabled. */
  describedBy: string | undefined
  onToggle: (game: BowlGameRow, included: boolean) => void
}

/** The Include checkbox (44x44 tap area) for a bowl, or the "In" badge for a playoff row. */
function IncludeControl({ game, canToggle, lockReason, pending, describedBy, onToggle }: IncludeProps) {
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
        aria-describedby={lockReason !== null ? describedBy : undefined}
      />
    </label>
  )
}

const snapName = (t: TeamSnap | null) => t?.name ?? 'TBD'
const asPending = (g: BowlGameRow) => (g.pending_change ? (g.pending_change as unknown as PendingChange) : null)
const joinNames = (names: string[]) => names.join(' and ')
/** A bowl that is not on the sheet: no held change or void applies to it. Playoff rows always count. */
const droppedBowl = (g: BowlGameRow) => g.round === 'bowl' && !g.included
/** What a row's held change was when an error was shown, so the error goes once the change is different. */
const pendingKey = (g: BowlGameRow) => JSON.stringify(g.pending_change ?? null)
/**
 * Which bracket row a playoff row is (`Semifinal · 1 and 4 seeds' side`), so two rows of a round can
 * be told apart before and after a match. null for a bowl, the championship, or when it is already
 * the row's title.
 */
const slotLabel = (g: BowlGameRow): string | null => {
  if (g.round === 'bowl' || !g.bracket_slot) return null
  const label = placeholderSlotLabel(g.bracket_slot as Slot)
  return label && label !== g.name ? label : null
}

type DialogState =
  | { kind: 'confirm'; game: BowlGameRow; pending: PendingChange; locked: boolean }
  | { kind: 'include'; game: BowlGameRow; included: boolean }
  | { kind: 'void'; game: BowlGameRow }
  | { kind: 'match'; game: BowlGameRow }

/** The Use / Drop / Void button a held change gets, or null when no button would do anything. */
function confirmLabel(game: BowlGameRow, pending: PendingChange, locked: boolean): string | null {
  if (game.round !== 'bowl') return pending.kind === 'canceled' ? null : 'Use these teams'
  if (locked) return 'Void this game'
  if (pending.kind === 'canceled') return 'Drop this game'
  return pending.home_team && pending.away_team ? 'Use these teams' : null
}

function confirmBody(game: BowlGameRow, pending: PendingChange, locked: boolean, entryCount: number): string {
  if (game.round === 'bowl' && locked) return 'The game is voided: it scores 0 for everyone.'
  if (pending.kind === 'canceled') return "The game comes off the sheet and everyone's pick for it is deleted. This can't be undone."
  const sheet = 'The sheet will show the new teams.'
  if (game.round !== 'bowl' || entryCount === 0) return sheet
  const next = new Set([pending.home_team?.id, pending.away_team?.id])
  const now = [asTeam(game.home_team), asTeam(game.away_team)].filter((t): t is TeamSnap => !!t)
  const leaving = now.filter(t => !next.has(t.id)).map(t => t.name)
  const staying = now.filter(t => next.has(t.id)).map(t => t.name)
  if (leaving.length === 0) return sheet
  return `Picks on ${joinNames(leaving)} are cleared, and those entries will owe a new pick.${staying.length > 0 ? ` Picks on ${joinNames(staying)} stay.` : ''}`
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
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [dialogBusy, setDialogBusy] = useState(false)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState(false)
  const [rowErrors, setRowErrors] = useState<Record<string, { message: string; seen: string }>>({})
  // The page takes a few seconds to come back after a change; until it does, the rows show the old state.
  const [refreshing, startRefresh] = useTransition()
  const refresh = () => startRefresh(() => router.refresh())

  const bowls = games.filter(g => g.round === 'bowl')
  // Unknown or missing slots sort last.
  const slotOrder = (g: BowlGameRow) => {
    const i = SLOTS.indexOf(g.bracket_slot as (typeof SLOTS)[number])
    return i === -1 ? SLOTS.length : i
  }
  const playoff = games.filter(g => g.round !== 'bowl').sort((a, b) => slotOrder(a) - slotOrder(b))
  // Same rule the settings route enforces, per row: what a click on this box would do, and whether it may.
  const now = new Date()
  const locked = !!bowlPool.lock_at && now.getTime() >= Date.parse(bowlPool.lock_at)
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
      if (!ok) throw new Error(data.error ?? 'Could not check with ESPN')
      toast.success('Up to date with ESPN')
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not check with ESPN')
      refresh()
    } finally {
      setSyncing(false)
    }
  }

  const setRowError = (game: BowlGameRow, message: string | null) =>
    setRowErrors(prev => {
      const rest = Object.fromEntries(Object.entries(prev).filter(([k]) => k !== game.id))
      return message ? { ...rest, [game.id]: { message, seen: pendingKey(game) } } : rest
    })
  /** A row's error, shown only while the row's held change is still the one it was about. */
  const rowError = (g: BowlGameRow): string | null => {
    const e = rowErrors[g.id]
    return e && e.seen === pendingKey(g) ? e.message : null
  }

  const postSetting = async (game: BowlGameRow, body: Record<string, unknown>, fallback: string): Promise<string | null> => {
    try {
      const { ok, data } = await postJson('/api/bowl/settings', { bowlPoolId: bowlPool.id, gameId: game.id, ...body })
      return ok ? null : (data.error ?? fallback)
    } catch (e) {
      return e instanceof Error ? e.message : fallback
    } finally {
      refresh()
    }
  }

  const setIncluded = async (game: BowlGameRow, included: boolean) => {
    setTogglingId(game.id)
    const error = await postSetting(game, { action: 'set_included', included }, 'Could not update game')
    if (error) toast.error(error)
    setTogglingId(null)
  }

  // A box that reopens the sheet or deletes picks asks first; any other change posts at once.
  const toggle = (game: BowlGameRow, included: boolean) => {
    const change = includeChange({ pool: bowlPool, game, included, entryCount, now: new Date() })
    if (change.allowed && (change.reopens || change.clearsPicks)) setDialog({ kind: 'include', game, included })
    else void setIncluded(game, included)
  }

  const openDialog = (d: DialogState) => {
    setReason('')
    setReasonError(false)
    setDialog(d)
  }

  const runDialog = async () => {
    if (!dialog) return
    const { game } = dialog
    if (dialog.kind === 'include') {
      setDialog(null)
      await setIncluded(game, dialog.included)
      return
    }
    let body: Record<string, unknown>
    if (dialog.kind === 'confirm') {
      body = { action: 'confirm_change', seen: seenOf(dialog.pending) }
    } else {
      const text = reason.trim()
      if (text.length < 3 || text.length > 120) { setReasonError(true); return }
      body = { action: 'void_game', reason: text }
    }
    setDialogBusy(true)
    setRowError(game, null)
    const error = await postSetting(game, body, 'Could not update game')
    if (error) setRowError(game, error)
    setDialogBusy(false)
    setDialog(null)
  }

  const unmatch = async (game: BowlGameRow) => {
    setTogglingId(game.id)
    setRowError(game, null)
    const error = await postSetting(game, { action: 'unmatch_slot' }, 'Could not unmatch the game')
    if (error) setRowError(game, error)
    setTogglingId(null)
  }

  const undoVoid = async (game: BowlGameRow) => {
    setTogglingId(game.id)
    setRowError(game, null)
    const error = await postSetting(game, { action: 'unvoid_game' }, 'Could not undo the void')
    if (error) setRowError(game, error)
    setTogglingId(null)
  }

  // The table and the phone list both render, so each row's ids carry the layout they sit in.
  const reasonId = (g: BowlGameRow, layout: string) => `include-reason-${layout}-${g.id}`
  const include = (g: BowlGameRow, canToggle: boolean, layout: string) => (
    <IncludeControl
      game={g}
      canToggle={canToggle}
      lockReason={canToggle ? reasonFor(g) : null}
      pending={togglingId === g.id || refreshing}
      describedBy={lockReason ? LOCK_REASON_ID : reasonId(g, layout)}
      onToggle={toggle}
    />
  )

  /** Under a row's matchup: what ESPN changed and the button for it, the void state, and the Include box's reason. */
  const notes = (g: BowlGameRow, canToggle: boolean, layout: string) => {
    const isBowl = g.round === 'bowl'
    const dropped = droppedBowl(g)
    const pending = g.voided || dropped ? null : asPending(g)
    const label = pending ? confirmLabel(g, pending, locked) : null
    const refusal = pending && !label
      ? (pending.kind === 'canceled' ? PLAYOFF_CANCEL_ERROR : TEAMS_NOT_KNOWN_ERROR)
      : null
    const includeReason = canToggle && !lockReason ? reasonFor(g) : null
    const busy = togglingId === g.id || dialogBusy || refreshing
    const error = rowError(g)
    const place = slotLabel(g)
    return (
      <div className="mt-1 space-y-1 text-sm font-normal">
        {place && <p className="text-ink-muted">{place}</p>}
        {pending && (
          <p>
            {pending.kind === 'canceled'
              ? (pending.unlisted ? 'ESPN no longer lists this game with the bowls.' : 'ESPN lists this game as canceled.')
              : `ESPN now lists ${snapName(pending.away_team)} vs ${snapName(pending.home_team)}.`}
          </p>
        )}
        {refusal && <p className="text-ink-muted">{refusal}</p>}
        {pending && label && (
          <Button variant="outline" disabled={busy} onClick={() => openDialog({ kind: 'confirm', game: g, pending, locked })}>
            {label}
          </Button>
        )}
        {g.voided && (
          <p>
            <span className="font-semibold">Voided: {g.void_reason}</span>
          </p>
        )}
        {locked && isBowl && !dropped && g.voided && (
          <Button variant="outline" disabled={busy} onClick={() => void undoVoid(g)}>Undo void</Button>
        )}
        {locked && isBowl && !dropped && !g.voided && !pending && (
          <Button variant="outline" disabled={busy} onClick={() => openDialog({ kind: 'void', game: g })}>Void</Button>
        )}
        {!isBowl && (g.espn_event_id ? (
          <p className="text-ink-muted">Matched to an ESPN game.</p>
        ) : (
          <>
            <p className="text-ink-muted">Not matched to an ESPN game yet. It matches by itself once ESPN names a team in it.</p>
            <Button variant="outline" disabled={busy} onClick={() => setDialog({ kind: 'match', game: g })}>Match by hand</Button>
          </>
        ))}
        {!isBowl && canUnmatch(g) && (
          <Button variant="outline" disabled={busy} onClick={() => void unmatch(g)}>Unmatch</Button>
        )}
        {includeReason && <p id={reasonId(g, layout)} className="text-ink-muted">{includeReason}</p>}
        {error && <p className="font-semibold text-stamp" role="alert">{error}</p>}
      </div>
    )
  }

  /** The "Change pending" tag beside a row's name; a dropped bowl has none. */
  const pendingTag = (g: BowlGameRow) => (g.pending_change && !droppedBowl(g) ? <PendingChange /> : null)

  // One list of rows feeds both layouts: a table from lg up, stacked rows below (a tablet is too
  // narrow for the table's six columns: the Include box would scroll out of sight).
  const rows = [...bowls.map(g => ({ g, canToggle: true })), ...playoff.map(g => ({ g, canToggle: false }))]

  const tableRow = ({ g, canToggle }: (typeof rows)[number]) => (
    <tr key={g.id} className="border-t border-rule align-top">
      <td className="whitespace-nowrap px-3 py-2 tabular-nums"><Kickoff game={g} /></td>
      <td className="px-3 py-2 font-semibold">
        {g.name}
        {pendingTag(g)}
        {notes(g, canToggle, 't')}
      </td>
      <td className="px-3 py-2">{teamLabel(g.away_team)}</td>
      <td className="px-3 py-2">{teamLabel(g.home_team)}</td>
      <td className="whitespace-nowrap px-3 py-2 text-ink-muted">{g.odds_details ?? '—'}</td>
      <td className="px-1 py-0">{include(g, canToggle, 't')}</td>
    </tr>
  )

  const listRow = ({ g, canToggle }: (typeof rows)[number]) => (
    <li key={g.id} className="py-1">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 font-semibold">
          {g.name}
          {pendingTag(g)}
        </p>
        <div className="shrink-0">{include(g, canToggle, 'l')}</div>
      </div>
      <p className="tabular-nums"><Kickoff game={g} /></p>
      <p className="text-ink-muted">
        {teamLabel(g.away_team)} at {teamLabel(g.home_team)}
        {g.odds_details && <> · {g.odds_details}</>}
      </p>
      {notes(g, canToggle, 'l')}
    </li>
  )

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle className="text-base">Schedule</CardTitle>
        <Button variant="outline" onClick={sync} disabled={syncing}>
          {syncing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          {games.length === 0 ? 'Load the schedule' : 'Check scores now'}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1 text-sm">
          <p>
            {bowlPool.lock_at
              ? <>Entries lock <span className="font-semibold"><LocalTime at={bowlPool.lock_at} /></span>{!bowlPool.lock_at_override && ' (first included kickoff)'}.</>
              : <span className="text-ink-muted">Entries lock at the first included kickoff once the schedule is loaded.</span>}
          </p>
          <p className="text-ink-muted">
            {bowlPool.last_synced_at ? <>Teams, times and scores update by themselves. Last checked <LocalTime at={bowlPool.last_synced_at} />.</> : 'Not loaded yet.'}
          </p>
          {bowlPool.last_sync_error && (
            <p className="font-semibold text-stamp" role="alert">{bowlPool.last_sync_error}</p>
          )}
          {lockReason && <p id={LOCK_REASON_ID} className="text-ink-muted">{lockReason}</p>}
        </div>

        {games.length === 0 ? (
          <p className="text-sm text-ink-muted">No games yet. Press Load the schedule to bring in the postseason from ESPN.</p>
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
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
            <ul className="divide-y divide-rule border-y border-rule text-sm lg:hidden">{rows.map(listRow)}</ul>
          </>
        )}

        {dialog?.kind === 'match' && (
          <SlotMatchDialog
            bowlPoolId={bowlPool.id}
            game={dialog.game}
            onClose={() => setDialog(null)}
            onMatched={synced => {
              setDialog(null)
              toast.success(synced ? "Matched to ESPN's game." : 'Matched. Press Check scores now to fill in the date.')
              refresh()
            }}
          />
        )}

        <AlertDialog open={dialog !== null && dialog.kind !== 'match'} onOpenChange={open => { if (!open && !dialogBusy) setDialog(null) }}>
          {dialog && dialog.kind !== 'match' && (() => {
            const g = dialog.game
            const copy =
              dialog.kind === 'confirm'
                ? { title: confirmLabel(g, dialog.pending, dialog.locked) ?? '', body: confirmBody(g, dialog.pending, dialog.locked, entryCount), action: confirmLabel(g, dialog.pending, dialog.locked) ?? '' }
                : dialog.kind === 'include'
                  ? dialog.included
                    ? { title: `Add ${g.name}?`, body: `${entryCount === 1 ? 'The 1 entry' : `All ${entryCount} entries`} will owe a pick for ${g.name}. You can email them from the Entries tab.`, action: 'Add game' }
                    : { title: `Drop ${g.name}?`, body: `Everyone's pick for ${g.name} is deleted. This can't be undone.`, action: 'Drop game' }
                  : { title: `Void ${g.name}?`, body: `The game is voided: it scores 0 for everyone. The leaderboard shows everyone the reason.${g.status === 'final' ? ' This game is already final, so the standings will change.' : ''}`, action: 'Void game' }
            return (
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{copy.title}</AlertDialogTitle>
                  <AlertDialogDescription>{copy.body}</AlertDialogDescription>
                </AlertDialogHeader>
                {dialog.kind === 'void' && (
                  <div className="space-y-1">
                    <Label htmlFor="void-reason">Reason</Label>
                    <Input
                      id="void-reason"
                      value={reason}
                      onChange={e => { setReason(e.target.value); setReasonError(false) }}
                      aria-invalid={reasonError}
                      aria-describedby={reasonError ? 'void-reason-error' : undefined}
                    />
                    {reasonError && <p id="void-reason-error" className="text-sm font-semibold text-stamp">{VOID_REASON_ERROR}</p>}
                  </div>
                )}
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={dialogBusy}>Cancel</AlertDialogCancel>
                  <AlertDialogAction disabled={dialogBusy || refreshing} onClick={e => { e.preventDefault(); void runDialog() }}>
                    {copy.action}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            )
          })()}
        </AlertDialog>
      </CardContent>
    </Card>
  )
}
