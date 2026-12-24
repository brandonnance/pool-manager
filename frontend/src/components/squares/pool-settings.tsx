'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { formatSlugInput, validateSlugFormat } from '@/lib/slug'
import { squaresOn, type GridSize } from '@/lib/squares/grid-size'
import { momentsInWords, scoringModeFor } from '@/lib/squares/win-moments'
import { MomentsPicker, type MomentsChoice } from './moments-picker'
import { squaresEventName } from '@/lib/squares/labels'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'

interface PoolSettingsProps {
  sqPoolId: string
  publicSlug: string | null
  numbersLocked: boolean
  reverseScoring: boolean
  mode: string | null
  /** sq_pools.event_type; omitted by single-game pools */
  eventType?: string | null
  /** The pool's games, so a college pool can be named for what it holds (playoff only, or bowls too) */
  games?: Array<{ round: string; included?: boolean | null }>
  /** One-game pools: when a winner is picked. Left out by pools of many games. */
  winners?: MomentsChoice
  poolStatus: string
  isSuperAdmin?: boolean
  gridSize: GridSize
  /** Squares with no name on them */
  openSquares: number
  /** A game is being played or finished: reversed digits can no longer change */
  anyGameStarted?: boolean
}

// Random first names for the test fill
const RANDOM_NAMES = [
  'Alice', 'Bob', 'Charlie', 'Diana', 'Eve', 'Frank', 'Grace', 'Henry',
  'Ivy', 'Jack', 'Kate', 'Leo', 'Maya', 'Noah', 'Olivia', 'Paul',
  'Quinn', 'Ruby', 'Sam', 'Tina', 'Uma', 'Victor', 'Wendy', 'Xavier',
  'Yara', 'Zack', 'Anna', 'Ben', 'Chloe', 'Dan', 'Emma', 'Finn',
  'Gina', 'Hugo', 'Iris', 'Jake', 'Kim', 'Liam', 'Mia', 'Nick'
]

type Asking = { kind: 'reverse'; on: boolean } | { kind: 'fill' } | { kind: 'winners'; to: MomentsChoice }

/** The Settings tab of a Squares pool. Locking and finishing are on the status strip. */
export function PoolSettings({
  sqPoolId, publicSlug, numbersLocked, reverseScoring, mode, eventType = null, games, winners, poolStatus,
  isSuperAdmin = false, gridSize, openSquares, anyGameStarted = false,
}: PoolSettingsProps) {
  const router = useRouter()
  const finished = poolStatus === 'completed'
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<Asking | null>(null)

  const setReverse = async (on: boolean) => {
    setBusy(true)
    const { error } = await createClient().from('sq_pools').update({ reverse_scoring: on }).eq('id', sqPoolId)
    if (error) toast.error(error.message)
    setBusy(false)
    router.refresh()
  }

  const setWinners = async ({ moments, everyScore }: MomentsChoice) => {
    setBusy(true)
    const { data, error } = await createClient().from('sq_pools')
      .update({ scoring_mode: scoringModeFor(moments, everyScore), win_moments: moments }).eq('id', sqPoolId).select('id')
    if (error || !data?.length) toast.error(error?.message ?? 'That was not saved. Reload the page and try again.')
    else toast.success('When winners are picked is saved')
    setBusy(false)
    router.refresh()
  }

  /** A made-up name on every open square, to try a pool out. */
  const fill = async () => {
    setBusy(true)
    const supabase = createClient()
    const { data: existing } = await supabase.from('sq_squares').select('row_index, col_index').eq('sq_pool_id', sqPoolId)
    const taken = new Set((existing ?? []).map((sq) => `${sq.row_index}-${sq.col_index}`))
    const inserts = Array.from({ length: squaresOn(gridSize) }, (_, i) => ({ row: Math.floor(i / gridSize), col: i % gridSize }))
      .filter(({ row, col }) => !taken.has(`${row}-${col}`))
      .map(({ row, col }) => ({
        sq_pool_id: sqPoolId, row_index: row, col_index: col, verified: true,
        participant_name: RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)],
      }))
    const { error } = inserts.length > 0 ? await supabase.from('sq_squares').insert(inserts) : { error: null }
    if (error) toast.error(error.message)
    setBusy(false)
    router.refresh()
  }

  const confirmed = () => {
    if (asking?.kind === 'reverse') void setReverse(asking.on)
    if (asking?.kind === 'fill') void fill()
    if (asking?.kind === 'winners') void setWinners(asking.to)
    setAsking(null)
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Rules for this pool</CardTitle>
          <CardDescription>
            {squaresEventName({ mode, event_type: eventType }, games)}
            , {gridSize}×{gridSize} grid
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {winners && (
            <WinnersRule
              key={`${winners.moments.join()} ${winners.everyScore}`}
              saved={winners}
              busy={busy}
              fixed={anyGameStarted || finished}
              onSave={(to) => (numbersLocked ? setAsking({ kind: 'winners', to }) : void setWinners(to))}
            />
          )}
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
            <span>
              Count reversed digits too
              <span className="mt-0.5 block text-ink-muted">Reverse scoring: each score also picks the square with the two digits swapped.</span>
            </span>
            <Switch
              checked={reverseScoring}
              disabled={busy || anyGameStarted || finished}
              // Once the numbers are out, this changes what every square is worth
              onCheckedChange={(on) => (numbersLocked ? setAsking({ kind: 'reverse', on }) : void setReverse(on))}
            />
          </label>
          {(anyGameStarted || finished) && (
            <p className="text-ink-muted">{`${winners ? 'These' : 'This'} can't change now that ${finished ? 'the pool is finished' : 'a game has started'}.`}</p>
          )}
        </CardContent>
      </Card>

      <LinkAddress key={publicSlug ?? ''} sqPoolId={sqPoolId} slug={publicSlug} fixed={finished ? 'Fixed now that the pool is finished.' : numbersLocked && publicSlug ? 'Fixed now that the numbers are locked.' : null} />

      {isSuperAdmin && !finished && openSquares > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Testing</CardTitle>
            <CardDescription>Only super admins see this.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" disabled={busy} onClick={() => setAsking({ kind: 'fill' })}>Fill with made-up names</Button>
          </CardContent>
        </Card>
      )}

      <AlertDialog open={asking !== null} onOpenChange={(open) => { if (!open) setAsking(null) }}>
        {asking && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {asking.kind === 'fill' ? 'Fill with made-up names?' : asking.kind === 'winners' ? 'Change when a winner is picked?' : asking.on ? 'Count reversed digits too?' : 'Stop counting reversed digits?'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {asking.kind === 'fill'
                  ? `This puts a made-up name on ${openSquares === 1 ? 'the 1 open square' : `all ${openSquares} open squares`}, marked verified. Each one has to be cleared by hand afterwards, so never do it in a real pool.`
                  : asking.kind === 'winners'
                    ? `The numbers are already drawn and people may be counting on the rule they saw. Winners would be picked at: ${momentsInWords(asking.to.moments, asking.to.everyScore)}.`
                    : 'The numbers are already drawn, so this changes who wins every game in this pool.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={confirmed}>{asking.kind === 'fill' ? 'Fill them' : asking.kind === 'winners' ? 'Change it' : asking.on ? 'Count them' : 'Stop counting them'}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </>
  )
}

/** The picker with its own Save, which shows only once something differs from what is saved */
function WinnersRule({ saved, busy, fixed, onSave }: { saved: MomentsChoice; busy: boolean; fixed: boolean; onSave: (to: MomentsChoice) => void }) {
  const [choice, setChoice] = useState(saved)
  const changed = choice.everyScore !== saved.everyScore || choice.moments.join() !== saved.moments.join()
  return (
    <div className="space-y-2 border-b border-rule pb-3">
      <MomentsPicker value={fixed ? saved : choice} onChange={setChoice} disabled={busy || fixed} />
      {changed && !fixed && <Button disabled={busy} aria-label="Save when winners are picked" onClick={() => onSave(choice)}>{busy ? 'Saving…' : 'Save'}</Button>}
    </div>
  )
}

function LinkAddress({ sqPoolId, slug, fixed }: { sqPoolId: string; slug: string | null; fixed: string | null }) {
  const router = useRouter()
  const [value, setValue] = useState(slug ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const next = value.trim().toLowerCase()
    const invalid = validateSlugFormat(next)
    if (invalid) { setError(invalid); return }
    setSaving(true)
    setError(null)
    const { error: failed } = await createClient().from('sq_pools').update({ public_slug: next }).eq('id', sqPoolId)
    setSaving(false)
    if (failed) {
      setError(failed.code === '23505' ? 'Another pool already uses that address. Try a different one.' : failed.message)
      return
    }
    toast.success('The share link address is saved')
    router.refresh()
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Share link address</CardTitle></CardHeader>
      <CardContent className="text-sm">
        <form onSubmit={save} className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="shrink-0 font-semibold">/view/</span>
            <Input
              aria-label="Share link address"
              aria-invalid={error !== null}
              aria-describedby="link-address-note"
              value={value}
              disabled={fixed !== null || saving}
              placeholder="your-pool-name"
              onChange={(e) => { setValue(formatSlugInput(e.target.value)); setError(null) }}
              className="min-w-0 flex-1"
            />
            {fixed === null && <Button type="submit" variant="outline" disabled={saving || !value.trim() || value === slug}>{saving ? 'Saving…' : 'Save'}</Button>}
          </div>
          <p id="link-address-note" className={error ? 'font-semibold text-stamp' : 'text-ink-muted'} role={error ? 'alert' : undefined}>
            {error ?? fixed ?? (slug ? 'You can change this until the numbers are locked. The old link stops working.' : 'Choose the address people open to see the grid.')}
          </p>
        </form>
      </CardContent>
    </Card>
  )
}
