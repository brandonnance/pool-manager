/**
 * @fileoverview Join pool action component
 * @route Used on /join/[token] page
 * @auth Required (user must be authenticated)
 *
 * @description
 * Client component that handles the pool join request submission.
 * Calls the request_join_pool RPC to create a pending pool membership.
 * Shows success message and redirects to dashboard on completion.
 *
 * @features
 * - Calls request_join_pool RPC with invite token
 * - Loading state during submission
 * - Error handling with user-friendly messages
 * - Success state with pending approval message
 * - Auto-redirect to dashboard after join
 *
 * @flow
 * 1. User clicks "Request to Join" button
 * 2. RPC creates pool_membership with status='pending'
 * 3. RPC also creates org_membership if user not already in org
 * 4. Success message shown, redirect to dashboard after 2s
 * 5. Approved on /pools/[id]/members, or on the pool's Settings tab when the invite is to help run it
 */
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

/** Props for JoinPoolAction component */
interface JoinPoolActionProps {
  token: string
  /** To help run the pool, not to play in it */
  toRun: boolean
}

/** Result from request_join_pool RPC */
interface JoinResult {
  success: boolean
  error?: string
  pool_id?: string
  pool_name?: string
  membership_id?: string
}

/**
 * Join pool action button - Client Component
 * Handles the RPC call to request pool membership.
 */
export function JoinPoolAction({ token, toRun }: JoinPoolActionProps) {
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const router = useRouter()

  const handleJoin = async () => {
    setIsLoading(true)
    setError(null)

    const supabase = createClient()

    // Call the RPC to join the pool
    const { data, error: rpcError } = await supabase.rpc('request_join_pool', { p_token: token })

    if (rpcError) {
      setError(rpcError.message)
      setIsLoading(false)
      return
    }

    const result = data as unknown as JoinResult

    if (!result.success) {
      setError(result.error || 'Failed to join pool')
      setIsLoading(false)
      return
    }

    setSuccess(true)

    // Redirect to dashboard after a short delay (pending members can't view pool yet)
    setTimeout(() => {
      router.push('/dashboard')
    }, 2000)
  }

  if (success) {
    return (
      <div className="space-y-4">
        <div className="p-4 bg-ledger-tint text-ledger rounded-md">
          <p className="font-medium">Request submitted!</p>
          <p className="text-sm mt-1">{toRun ? 'An organization admin decides next. Once they say yes, the pool is on your dashboard.' : 'Your request to join is pending approval by a commissioner.'}</p>
        </div>
        <p className="text-sm text-ink-muted">Redirecting to your dashboard...</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="p-4 bg-stamp/5 text-stamp rounded-md text-sm">
          {error}
        </div>
      )}

      <button
        onClick={handleJoin}
        disabled={isLoading}
        className="w-full min-h-11 px-6 py-3 text-sm font-semibold text-white bg-ledger hover:bg-ledger-deep rounded-md disabled:opacity-50"
      >
        {isLoading ? 'Sending...' : toRun ? 'Ask to help run it' : 'Request to Join'}
      </button>

      <p className="text-xs text-ink-muted">
        {toRun
          ? "An organization admin has to say yes. To play, use the pool's own link instead."
          : 'After joining, a commissioner will need to approve your request.'}
      </p>
    </div>
  )
}
