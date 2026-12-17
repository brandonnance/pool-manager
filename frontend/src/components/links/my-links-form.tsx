'use client'

import { useId, useState } from 'react'
import { Loader2, Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/**
 * "Email me my links": a player with no account gets the private link of every pool they are in,
 * by email only. The words are the same whether or not the address is in a pool. `email` is for
 * someone whose address the page already knows: one button, nothing to type.
 */
export function MyLinksForm({ email: known }: { email?: string }) {
  const inputId = useId()
  const [typed, setTyped] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState<string | null>(null)
  const email = known ?? typed.trim()

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email || state === 'sending') return
    setState('sending')
    setError(null)
    try {
      const res = await fetch('/api/my-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      if (res.ok) return setState('sent')
      const reply: { error?: string } = await res.json().catch(() => ({}))
      setError(reply.error ?? 'Something went wrong. Try again.')
    } catch {
      setError('We couldn’t reach the site. Check your connection and try again.')
    }
    setState('idle')
  }

  if (state === 'sent') {
    const address = <span className="break-words font-semibold text-ink">{email}</span>
    return (
      <div className="space-y-2">
        <div role="status" className="rounded-md border border-rule bg-paper-shade p-4 text-sm">
          <p className="flex items-center gap-2 font-bold"><Mail className="size-4" aria-hidden /> Check your email</p>
          <p className="mt-1 text-ink-muted">
            {known ? <>Your private links are on the way to {address}.</> : <>If {address} is in a pool, your private links are on the way.</>}{' '}
            Nothing after a few minutes? Look in your junk folder, then ask whoever runs your pool.
          </p>
        </div>
        {!known && (
          <Button type="button" variant="link" size="sm" className="px-0" onClick={() => setState('idle')}>Use another email</Button>
        )}
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {known === undefined && (
        <div className="space-y-2">
          <Label htmlFor={inputId}>Your email</Label>
          <Input
            id={inputId}
            type="email"
            required
            autoComplete="email"
            autoCapitalize="none"
            placeholder="you@example.com"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
      )}
      <Button type="submit" className={known === undefined ? 'w-full' : undefined} disabled={state === 'sending'}>
        {state === 'sending' && <Loader2 className="size-4 animate-spin" aria-hidden />}
        Email me my links
      </Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  )
}
