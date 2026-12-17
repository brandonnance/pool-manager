'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { DeleteUserButton } from '@/components/admin/delete-user-button'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface UserActionsProps {
  userId: string
  userName: string
  email: string | null
  /** Why the account has to stay, null when it can be deleted; undefined when that could not be read */
  kept: string | null | undefined
  isDeactivated: boolean
  isSuperAdmin: boolean
  isCurrentUser: boolean
}

export function UserActions({
  userId,
  userName,
  email,
  kept,
  isDeactivated,
  isSuperAdmin,
  isCurrentUser,
}: UserActionsProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  // Don't show actions for current user or other super admins
  if (isCurrentUser || isSuperAdmin) {
    return (
      <span className="text-sm text-muted-foreground">
        {isCurrentUser ? 'You' : 'Protected'}
      </span>
    )
  }

  const handleAction = async () => {
    setIsLoading(true)
    setError(null)

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, action: isDeactivated ? 'reactivate' : 'deactivate' }),
      }).catch(() => { throw new Error('That did not go through. Check your connection and try again.') })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data?.error ?? 'That did not go through. Try again.')
      }

      setIsDialogOpen(false)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
        <Button variant="outline" size="sm" className="min-h-11 lg:min-h-8" onClick={() => setIsDialogOpen(true)}>
          {isDeactivated ? 'Reactivate' : 'Deactivate'}
        </Button>
        {kept === null && <DeleteUserButton userId={userId} userName={userName} email={email} />}
      </div>
      {kept !== null && (
        <p className="mt-1.5 text-xs text-ink-muted lg:ml-auto lg:max-w-56 lg:whitespace-normal lg:text-right">
          {kept === undefined ? 'Could not check whether this account can be deleted. Reload the page.' : `Can’t be deleted. ${kept}`}
        </p>
      )}

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className={isDeactivated ? 'text-ledger' : 'text-stamp'}>
              {isDeactivated ? 'Reactivate user' : 'Deactivate user'}
            </DialogTitle>
            <DialogDescription className="text-base">
              {isDeactivated ? (
                <>
                  Are you sure you want to reactivate <strong>{userName}</strong>?
                  They can sign in again right away.
                </>
              ) : (
                <>
                  Are you sure you want to deactivate <strong>{userName}</strong>?
                  They will not be able to sign in.
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="py-4 space-y-4">
            {isDeactivated ? (
              <Alert>
                <AlertDescription>
                  <strong>What happens when you reactivate:</strong>
                  <ul className="list-disc ml-4 mt-2 space-y-1">
                    <li>They sign in with the same email and password</li>
                    <li>They are still in the organizations and pools they were in</li>
                  </ul>
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="destructive">
                <AlertDescription>
                  <strong>What happens when you deactivate:</strong>
                  <ul className="list-disc ml-4 mt-2 space-y-1">
                    <li>Every page closes to them now, even if they are signed in</li>
                    <li>Nothing of theirs is deleted, and standings still show their name</li>
                    <li>A private link for Bowl Buster or Desperation still works: turn that off in the pool</li>
                    <li>You can reactivate them at any time</li>
                  </ul>
                </AlertDescription>
              </Alert>
            )}

            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsDialogOpen(false)}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={isDeactivated ? 'default' : 'destructive'}
              onClick={handleAction}
              disabled={isLoading}
            >
              {isLoading
                ? (isDeactivated ? 'Reactivating...' : 'Deactivating...')
                : (isDeactivated ? 'Reactivate user' : 'Deactivate user')
              }
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
