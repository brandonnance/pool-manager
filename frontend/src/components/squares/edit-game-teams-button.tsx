'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Pencil } from 'lucide-react'
import type { EspnGameCheck } from '@/lib/squares/types'

interface EditGameTeamsButtonProps {
  gameId: string
  gameName: string
  homeTeam: string
  awayTeam: string
  espnGameId: string | null
  /**
   * Show the ESPN game id field: NFL playoffs and March Madness games only. A
   * single-game pool is scored by hand and a College Football game takes its id
   * from "Load games from ESPN", so neither shows it.
   */
  linksToEspn?: boolean
  /** Size of the pencil button; the default is a full-size tap target */
  triggerClassName?: string
}

/** The last ESPN check: for which id, and what came back */
type Check =
  | { id: string; state: 'checking' }
  | { id: string; state: 'ok'; result: EspnGameCheck }
  | { id: string; state: 'failed'; error: string }

const ENDPOINT = '/api/squares/game-teams'

export function EditGameTeamsButton({
  gameId,
  gameName,
  homeTeam,
  awayTeam,
  espnGameId,
  linksToEspn = false,
  triggerClassName = 'size-11',
}: EditGameTeamsButtonProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [home, setHome] = useState(homeTeam)
  const [away, setAway] = useState(awayTeam)
  const [espnId, setEspnId] = useState(espnGameId ?? '')
  const [check, setCheck] = useState<Check | null>(null)

  const trimmedId = espnId.trim()
  const linking = linksToEspn && trimmedId !== ''
  // Only a check of the id now in the field counts
  const current = check && check.id === trimmedId ? check : null
  const checked = current?.state === 'ok' ? current.result : null
  const teamsFromEspn = linking && checked?.bothNamed === true
  const canSave =
    !isLoading &&
    (!linking || checked !== null) &&
    (teamsFromEspn || (home.trim() !== '' && away.trim() !== ''))

  const handleCheck = async () => {
    const id = trimmedId
    setCheck({ id, state: 'checking' })
    try {
      const params = new URLSearchParams({ sqGameId: gameId, espnGameId: id })
      const res = await fetch(`${ENDPOINT}?${params}`)
      const json = await res.json().catch(() => ({}))
      setCheck(
        res.ok
          ? { id, state: 'ok', result: json as EspnGameCheck }
          : { id, state: 'failed', error: json.error ?? 'Could not check that id. Try again.' }
      )
    } catch {
      setCheck({ id, state: 'failed', error: 'Could not reach the server. Try again.' })
    }
  }

  const handleSave = async () => {
    setIsLoading(true)
    setError(null)
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sqGameId: gameId,
          homeTeam: home.trim(),
          awayTeam: away.trim(),
          ...(linksToEspn ? { espnGameId: trimmedId } : {}),
        }),
      })
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        setError(json.error ?? 'Could not save. Try again.')
        return
      }
      setOpen(false)
      router.refresh()
    } catch {
      setError('Could not reach the server. Try again.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleOpenChange = (newOpen: boolean) => {
    setOpen(newOpen)
    if (newOpen) {
      // Reset to current values when opening
      setHome(homeTeam)
      setAway(awayTeam)
      setEspnId(espnGameId ?? '')
      setCheck(null)
      setError(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" className={triggerClassName}>
          <Pencil className="h-3 w-3" />
          <span className="sr-only">Edit teams</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Teams</DialogTitle>
          <DialogDescription>{gameName}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="away-team">Away Team</Label>
            <Input
              id="away-team"
              className="h-11"
              value={away}
              onChange={(e) => setAway(e.target.value)}
              placeholder="e.g., Chiefs"
            />
          </div>

          <div className="text-center text-ink-muted">@</div>

          <div className="space-y-2">
            <Label htmlFor="home-team">Home Team</Label>
            <Input
              id="home-team"
              className="h-11"
              value={home}
              onChange={(e) => setHome(e.target.value)}
              placeholder="e.g., Bills"
            />
          </div>

          {linksToEspn && (
            <div className="space-y-2 border-t border-rule pt-4">
              <Label htmlFor="espn-game-id">
                ESPN Game ID <span className="font-normal text-ink-muted">(optional)</span>
              </Label>
              <div className="flex gap-2">
                <Input
                  id="espn-game-id"
                  className="h-11 min-w-0 flex-1"
                  inputMode="numeric"
                  value={espnId}
                  onChange={(e) => setEspnId(e.target.value)}
                  placeholder="e.g., 401772979"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 shrink-0 px-4"
                  onClick={handleCheck}
                  disabled={trimmedId === '' || current?.state === 'checking'}
                >
                  {current?.state === 'checking' ? 'Checking...' : 'Check'}
                </Button>
              </div>
              {current?.state === 'ok' && (
                <div className="space-y-1" aria-live="polite">
                  <p className="text-sm font-semibold text-ink">
                    ESPN lists: {current.result.awayTeam} at {current.result.homeTeam}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {current.result.bothNamed
                      ? "Saving uses ESPN's teams, in this order."
                      : 'ESPN has not named both teams yet, so the names above are kept.'}
                  </p>
                </div>
              )}
              {current?.state === 'failed' && (
                <p role="alert" className="text-xs font-semibold text-stamp">
                  {current.error}
                </p>
              )}
              <p className="text-xs text-ink-muted">
                The number in the game&apos;s ESPN web address. Check it before saving; scores then update on
                their own.
              </p>
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm font-semibold text-stamp">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" className="min-h-11" onClick={() => setOpen(false)} disabled={isLoading}>
            Cancel
          </Button>
          <Button className="min-h-11" onClick={handleSave} disabled={!canSave}>
            {isLoading ? 'Saving...' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
