'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'

/** Deletes one account for good, after saying what goes with it. Offered only for an account with nothing attached. */
export function DeleteUserButton({ userId, userName, email }: { userId: string; userName: string; email: string | null }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, action: 'delete' }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data?.error ?? 'That did not go through. Reload the page, and try again if they are still listed.')
        return
      }
      setOpen(false)
      router.refresh()
    } catch {
      setError('No answer came back. Reload the page, and try again if they are still listed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) { setOpen(next); setError(null) } }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="min-h-11 text-destructive lg:min-h-8">Delete</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete this account?</DialogTitle>
          <DialogDescription className="text-base text-ink">
            <strong className="block">{userName}</strong>
            {email && <span className="block break-words text-ink-muted">{email}</span>}
          </DialogDescription>
        </DialogHeader>

        <ul className="ml-5 list-disc space-y-1.5 text-sm">
          <li>They can no longer sign in, and every page closes to them now.</li>
          <li>They come off the list of any organization or pool they are a member of.</li>
          <li>Their Bowl Buster and Desperation entries stay, and their private links still work.</li>
          <li>They could make a new account later with the same email.</li>
        </ul>
        <p className="text-sm font-semibold">This can’t be undone.</p>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
          <Button type="button" variant="destructive" onClick={remove} disabled={busy}>{busy ? 'Deleting...' : 'Delete account'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
