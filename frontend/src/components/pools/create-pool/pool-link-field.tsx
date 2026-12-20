'use client'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { linkHelp, linkPrefix, type CreatablePoolType } from '@/lib/pools/pool-type-choices'
import { cn } from '@/lib/utils'

/**
 * The pool's link, shown as the whole address. It is filled in from the pool's name;
 * `Change` opens a box to edit the last part.
 */
export function PoolLinkField({
  type,
  slug,
  editing,
  onEdit,
  onChange,
  error,
  available,
  checking,
}: {
  type: CreatablePoolType
  slug: string
  editing: boolean
  onEdit: () => void
  onChange: (value: string) => void
  error?: string
  available: boolean | null
  checking: boolean
}) {
  const prefix = linkPrefix(type)
  if (prefix === null) return null
  const address = `${typeof window === 'undefined' ? '' : window.location.host}${prefix}`
  const problem = error ?? (available === false ? 'Someone already uses this link. Try another.' : null)

  return (
    <div className="space-y-1.5">
      {editing ? (
        <>
          <Label htmlFor="poolLink">Link for players</Label>
          <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center">
            <span className="shrink-0 break-all text-sm text-muted-foreground">{address}</span>
            <Input
              id="poolLink"
              value={slug}
              maxLength={50}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => onChange(e.target.value)}
              placeholder="your-pool-name"
              aria-invalid={problem ? true : undefined}
              className={cn('min-w-0', available === true && !problem && 'border-ledger')}
            />
          </div>
        </>
      ) : (
        <>
          <div className="text-sm font-medium">Link for players</div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2">
            <span className="min-w-0 break-all text-sm">
              {slug ? `${address}${slug}` : <span className="text-muted-foreground">{address}your-pool-name</span>}
            </span>
            <Button type="button" variant="link" size="sm" className="h-11 px-0 md:h-8" onClick={onEdit}>
              Change
            </Button>
          </div>
        </>
      )}
      {problem ? (
        <p className="text-xs text-destructive">{problem}</p>
      ) : (
        <p className="text-xs text-muted-foreground">{checking ? 'Checking the link…' : linkHelp(type)}</p>
      )}
    </div>
  )
}
