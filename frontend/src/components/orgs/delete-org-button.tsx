'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

interface DeleteOrgButtonProps {
  orgId: string
  orgName: string
}

// Said whenever a failure comes after the delete has started removing pool data: the
// organization is then partly deleted, and pressing Delete again finishes it.
const ALREADY_REMOVED_NOTE =
  "Some pools' members, join links and squares data were already removed. Press Delete again to finish the deletion."

export function DeleteOrgButton({ orgId, orgName }: DeleteOrgButtonProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  const handleDelete = async () => {
    if (confirmText !== orgName) {
      setError(`Please type "${orgName}" to confirm`)
      return
    }

    setIsDeleting(true)
    setError(null)

    const supabase = createClient()

    try {
      // Verify user is super admin
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        throw new Error('Not authenticated')
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('is_super_admin')
        .eq('id', user.id)
        .single()

      if (!profile?.is_super_admin) {
        throw new Error('Only super admins can delete organizations')
      }

      // Get all pools in this org
      const { data: pools } = await supabase
        .from('pools')
        .select('id, name, type')
        .eq('org_id', orgId)

      // True once a pool step may have removed something
      let removedAny = false
      const failure = (message: string) =>
        new Error(removedAny ? `${message} ${ALREADY_REMOVED_NOTE}` : message)

      // Delete each pool's data
      for (const pool of pools ?? []) {
        const label = pool.name || pool.id
        const stepFailed = (what: string) =>
          failure(`Could not delete the ${what} of the squares pool "${label}". Deletion stopped there.`)
        // A non-squares pool's first step deletes something; a squares pool sets it after its first delete
        if (pool.type !== 'squares') removedAny = true
        if (pool.type === 'squares') {
          // Get sq_pool id first
          const { data: sqPool } = await supabase
            .from('sq_pools')
            .select('id')
            .eq('pool_id', pool.id)
            .single()

          if (sqPool) {
            // Get all game ids for this sq_pool
            const { data: sqGames, error: sqGamesError } = await supabase
              .from('sq_games')
              .select('id')
              .eq('sq_pool_id', sqPool.id)
            if (sqGamesError) throw stepFailed('games')

            const gameIds = sqGames?.map(g => g.id) ?? []

            if (gameIds.length > 0) {
              // Delete score changes
              const { error: changesError } = await supabase
                .from('sq_score_changes')
                .delete()
                .in('sq_game_id', gameIds)
              if (changesError) throw stepFailed('score changes')
              removedAny = true

              // Delete winners
              const { error: winnersError } = await supabase
                .from('sq_winners')
                .delete()
                .in('sq_game_id', gameIds)
              if (winnersError) throw stepFailed('winners')
              removedAny = true
            }

            // Delete games
            const { error: gamesError } = await supabase
              .from('sq_games')
              .delete()
              .eq('sq_pool_id', sqPool.id)
            if (gamesError) throw stepFailed('games')
            removedAny = true

            // Delete squares
            const { error: squaresError } = await supabase
              .from('sq_squares')
              .delete()
              .eq('sq_pool_id', sqPool.id)
            if (squaresError) throw stepFailed('squares')

            // Delete sq_pool (a row we know exists: zero rows deleted means it was skipped)
            const { data: deletedSqPools, error: sqPoolError } = await supabase
              .from('sq_pools')
              .delete()
              .eq('id', sqPool.id)
              .select('id')
            if (sqPoolError || !deletedSqPools || deletedSqPools.length === 0) {
              throw stepFailed('squares setup')
            }
          }
        }

        // Common deletions for all pool types (they remove members and links of every pool)
        removedAny = true
        // Delete pool memberships
        await supabase
          .from('pool_memberships')
          .delete()
          .eq('pool_id', pool.id)

        // Delete join links
        await supabase
          .from('join_links')
          .delete()
          .eq('pool_id', pool.id)

        // Delete audit log entries for this pool
        await supabase
          .from('audit_log')
          .delete()
          .eq('pool_id', pool.id)
      }

      // Delete all pools in the org
      const { data: deletedPools, error: poolsError } = await supabase
        .from('pools')
        .delete()
        .eq('org_id', orgId)
        .select('id')
      if (poolsError) {
        throw failure("Could not delete this organization's pools. The organization was not deleted.")
      }
      if ((deletedPools?.length ?? 0) < (pools?.length ?? 0)) {
        throw failure(
          "Some of this organization's pools were not deleted: the database did not remove them, possibly because you lack permission. The organization was not deleted."
        )
      }

      // Delete org memberships
      await supabase
        .from('org_memberships')
        .delete()
        .eq('org_id', orgId)

      // Delete audit log entries for this org
      await supabase
        .from('audit_log')
        .delete()
        .eq('org_id', orgId)

      // Finally delete the org itself
      const { data: deletedOrgs, error: orgError } = await supabase
        .from('organizations')
        .delete()
        .eq('id', orgId)
        .select('id')

      if (orgError) {
        throw failure('The organization itself could not be deleted.')
      }
      if (!deletedOrgs || deletedOrgs.length === 0) {
        throw failure(
          'The organization was not deleted: the database did not remove it, possibly because you lack permission.'
        )
      }

      setIsOpen(false)
      router.push('/orgs')
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete organization')
    } finally {
      setIsDeleting(false)
    }
  }

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open)
    if (!open) {
      setConfirmText('')
      setError(null)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="destructive" size="sm" className="w-full sm:w-auto">
          Delete Organization
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-stamp">Delete Organization</DialogTitle>
          <DialogDescription className="text-base">
            You are about to permanently delete <strong>{orgName}</strong>.
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 space-y-4">
          <Alert variant="destructive">
            <AlertDescription>
              <strong>WARNING: This action cannot be undone!</strong>
              <br /><br />
              Deleting this organization will permanently remove:
              <ul className="list-disc ml-4 mt-2 space-y-1">
                <li>All pools in this organization</li>
                <li>All pool memberships and entries</li>
                <li>All picks, scores, and game data</li>
                <li>All squares and payouts</li>
                <li>All join links and audit history</li>
                <li>All org memberships</li>
              </ul>
              <br />
              <strong>Users will NOT be deleted</strong>, but they will lose access
              to this organization and all its pools.
            </AlertDescription>
          </Alert>

          <div className="space-y-2">
            <label htmlFor="confirm" className="text-sm font-medium">
              Type <strong>{orgName}</strong> to confirm:
            </label>
            <Input
              id="confirm"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={orgName}
              className="font-mono"
            />
          </div>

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
            onClick={() => handleOpenChange(false)}
            disabled={isDeleting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleDelete}
            disabled={isDeleting || confirmText !== orgName}
          >
            {isDeleting ? 'Deleting...' : 'Delete Organization Permanently'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
