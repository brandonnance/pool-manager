import Link from 'next/link'
import { Card, CardContent } from '@/components/ui/card'
import { MyLinksForm } from '@/components/links/my-links-form'
import { CreateOrgButton } from '@/components/orgs/create-org-button'
import type { PlayerPool } from '@/lib/data/player-pools'

/**
 * The dashboard of someone in no organization. Most are players who made an account they did not
 * need, so it says where their picks are first and how to run a pool second.
 */
export function NoOrganization({ pools, email }: { pools: PlayerPool[]; email: string }) {
  return (
    <div className="space-y-6">
      <Card className="gap-4">
        <CardContent className="space-y-3">
          <h2 className="text-lg font-bold text-ink">You don’t need an account to play</h2>
          {pools.length > 0 ? (
            <>
              <p className="text-sm text-ink-muted">
                You’re already in {pools.length === 1 ? 'this pool' : 'these pools'}. Your picks are at the private link
                we emailed to <span className="break-words font-semibold text-ink">{email}</span>.
              </p>
              <ul className="divide-y divide-rule border-y border-rule">
                {pools.map((pool) => (
                  <li key={pool.id}>
                    <Link
                      href={pool.href}
                      className="flex min-h-11 items-center justify-between gap-3 py-3 font-semibold text-ink hover:bg-paper-shade"
                    >
                      <span className="min-w-0">{pool.name}</span>
                      <span className="shrink-0 text-sm text-ledger underline underline-offset-4">See the pool</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-ink-muted">Can’t find that email? We’ll send the links again.</p>
              <MyLinksForm email={email} />
            </>
          ) : (
            <>
              <p className="text-sm text-ink-muted">
                For Squares, Bowl Buster and NFL Desperation, use the link your commissioner shared. Already entered
                Bowl Buster or Desperation with another email? Enter that one and we’ll send the links to your picks.
              </p>
              <div className="max-w-sm"><MyLinksForm /></div>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="gap-4">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-ink">Want to run a pool?</h2>
            <p className="mt-1 text-sm text-ink-muted">Create an organization first. Your pools go inside it.</p>
          </div>
          <CreateOrgButton />
        </CardContent>
      </Card>
    </div>
  )
}
