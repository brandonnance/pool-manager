'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { POOL_TIMEZONE } from '@/lib/desperation/schedule'
import { placeholderSlotLabel, type Slot } from '@/lib/bowl/bracket'
import type { SlotOption } from '@/lib/bowl/slot-match'
import type { BowlGameRow } from '@/lib/bowl/sync'

export const fmtDayCT = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { timeZone: POOL_TIMEZONE, weekday: 'short', month: 'short', day: 'numeric' })

/** "Sat, Dec 12, 11:00 AM CT" */
export function fmtCT(iso: string): string {
  const time = new Date(iso).toLocaleTimeString('en-US', { timeZone: POOL_TIMEZONE, hour: 'numeric', minute: '2-digit' })
  return `${fmtDayCT(iso)}, ${time} CT`
}

interface Props {
  bowlPoolId: string
  game: BowlGameRow
  onClose: () => void
  onMatched: (synced: boolean) => void
}

type Options = { state: 'loading' } | { state: 'failed'; error: string } | { state: 'ready'; options: SlotOption[] }

const LOAD_FAILED = 'Could not reach ESPN. Try again.'

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch('/api/bowl/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data: Record<string, unknown> = await res.json().catch(() => ({}))
  return { ok: res.ok, data }
}

const errorText = (data: Record<string, unknown>, fallback: string) => (typeof data.error === 'string' ? data.error : fallback)

function optionLabel(o: SlotOption): string {
  const when = o.kickoffTbd ? `${fmtDayCT(o.kickoffAt)} time TBD` : fmtCT(o.kickoffAt)
  return `${o.name} · ${when}${o.teams.length > 0 ? ` · ${o.teams.join(' vs ')}` : ''}`
}

/** Pick which of ESPN's games a playoff row is: asks ESPN for the choices when it opens, writes only on Match. */
export function SlotMatchDialog({ bowlPoolId, game, onClose, onMatched }: Props) {
  const [loaded, setLoaded] = useState<Options>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [chosen, setChosen] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void (async () => {
      let next: Options
      try {
        const { ok, data } = await post({ bowlPoolId, action: 'slot_options', gameId: game.id })
        next = ok && Array.isArray(data.options)
          ? { state: 'ready', options: data.options as SlotOption[] }
          : { state: 'failed', error: errorText(data, LOAD_FAILED) }
      } catch {
        next = { state: 'failed', error: LOAD_FAILED }
      }
      if (live) setLoaded(next)
    })()
    return () => { live = false }
  }, [bowlPoolId, game.id, attempt])

  const retry = () => {
    setLoaded({ state: 'loading' })
    setChosen(null)
    setAttempt(n => n + 1)
  }

  const match = async () => {
    if (!chosen || saving) return
    setSaving(true)
    setError(null)
    try {
      const { ok, data } = await post({ bowlPoolId, action: 'match_slot', gameId: game.id, espnEventId: chosen })
      if (!ok) setError(errorText(data, 'Could not match the game.'))
      else onMatched(data.synced === true)
    } catch {
      setError('Could not match the game.')
    } finally {
      setSaving(false)
    }
  }

  const label = placeholderSlotLabel(game.bracket_slot as Slot) ?? game.name

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
      <DialogContent aria-describedby={undefined} className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          {/* Right padding keeps a wrapped title clear of the close button on a phone. */}
          <DialogTitle className="pr-6">Match by hand: {label}</DialogTitle>
        </DialogHeader>

        {loaded.state === 'loading' && (
          <p role="status" className="flex items-center gap-2 text-sm text-ink-muted">
            <Loader2 className="size-4 animate-spin" />
            Loading ESPN&apos;s games…
          </p>
        )}
        {loaded.state === 'failed' && (
          <div className="space-y-2">
            <p role="alert" className="text-sm font-semibold text-stamp">{loaded.error}</p>
            <Button variant="outline" onClick={retry}>Try again</Button>
          </div>
        )}
        {loaded.state === 'ready' && loaded.options.length === 0 && (
          <p className="text-sm">ESPN lists no unmatched game for this round.</p>
        )}
        {loaded.state === 'ready' && loaded.options.length > 0 && (
          <div role="radiogroup" aria-label="ESPN games" className="space-y-2">
            {loaded.options.map(o => (
              <button
                key={o.espnEventId}
                type="button"
                role="radio"
                aria-checked={chosen === o.espnEventId}
                disabled={saving}
                onClick={() => { setChosen(o.espnEventId); setError(null) }}
                className={cn(
                  'min-h-11 w-full rounded-sm border px-3 py-2 text-left text-sm',
                  chosen === o.espnEventId ? 'border-ink bg-paper-shade font-semibold' : 'border-rule',
                )}
              >
                {optionLabel(o)}
              </button>
            ))}
          </div>
        )}
        {loaded.state === 'ready' && (
          <p className="text-sm text-ink-muted">If this turns out wrong, the app moves the game to the right row once ESPN names a team in it.</p>
        )}

        {error && <p role="alert" className="text-sm font-semibold text-stamp">{error}</p>}

        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button disabled={!chosen || saving} onClick={() => void match()}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            Match
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
