'use client'

import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { PlayersStartHere } from '@/components/links/players-start-here'
import { createClient } from '@/lib/supabase/client'
import { safeNextPath } from '@/lib/safe-redirect'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'

export function SignupForm() {
  const searchParams = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)

  const redirectTo = safeNextPath(searchParams.get('next'))
  // An invite link brings people here who do need an account; anyone else may only want their picks
  const maybePlayer = redirectTo === '/dashboard'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)

    const supabase = createClient()

    // Build the callback URL with the redirect parameter
    const callbackUrl = `${window.location.origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: displayName,
        },
        emailRedirectTo: callbackUrl,
      },
    })

    if (error) {
      setError(error.message)
      setLoading(false)
      return
    }

    setSuccess(true)
    setLoading(false)
  }

  if (success) {
    return (
      <div className="mt-8 space-y-6">
        <Alert className="border-primary/20 bg-primary/5">
          <AlertTitle className="text-primary">Check your email</AlertTitle>
          <AlertDescription className="text-primary/80">
            We&apos;ve sent you a confirmation link. Please check your email to verify your account.
          </AlertDescription>
        </Alert>
        <div className="text-center">
          <Link href="/login" className="font-medium text-primary hover:text-primary/80">
            Back to login
          </Link>
        </div>
      </div>
    )
  }

  const form = (
    <form onSubmit={handleSubmit} className={maybePlayer ? 'space-y-6' : 'mt-8 space-y-6'}>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="displayName">Display Name</Label>
          <Input
            id="displayName"
            name="displayName"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your name"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="email">Email address</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
          <p className="text-xs text-muted-foreground">Must be at least 6 characters</p>
        </div>
      </div>

      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? 'Creating account...' : 'Create account'}
      </Button>

      <div className="text-center text-sm">
        <span className="text-muted-foreground">Already have an account?</span>{' '}
        <Link
          href={redirectTo !== '/dashboard' ? `/login?next=${encodeURIComponent(redirectTo)}` : '/login'}
          className="font-medium text-primary hover:text-primary/80"
        >
          Sign in
        </Link>
      </div>
    </form>
  )
  if (!maybePlayer) return form

  return (
    <div className="mt-8 space-y-8">
      <PlayersStartHere />
      <section className="space-y-5 border-t border-rule pt-6">
        <div>
          <h2 className="text-lg font-bold">Running a pool?</h2>
          <p className="mt-1 text-sm text-ink-muted">Create an account to set one up.</p>
        </div>
        {form}
      </section>
    </div>
  )
}
