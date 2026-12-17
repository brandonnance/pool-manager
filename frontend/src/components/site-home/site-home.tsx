/**
 * The super admin's home page: what needs them across every pool, what is coming up, every pool by
 * organization, the latest changes, whether scores and emails work, and a search for anyone.
 * One column on a phone.
 * Design: docs/superpowers/specs/2026-12-17-site-home-design.md
 */
import type { ReactNode } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { LocalTime } from '@/components/local-time'
import { CreateOrgButton } from '@/components/orgs/create-org-button'
import { CreatePoolButton } from '@/components/pools/create-pool-button'
import type { HomeOrg, SiteHome as Home } from '@/lib/data/site-home'
import type { HomeNeed } from '@/lib/pools/site-home'
import { cn } from '@/lib/utils'
import { ComingUp } from './coming-up'
import { FindAnyone } from './find-anyone'
import { HomePoolRow } from './home-pool-row'
import { LatestChanges } from './latest-changes'

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

function Panel({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={className}>
      <Card className="gap-3">
        <CardHeader><h2 className="text-base font-bold">{title}</h2></CardHeader>
        <CardContent className="text-sm">{children}</CardContent>
      </Card>
    </section>
  )
}

function NeedLine({ need }: { need: HomeNeed }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 sm:flex-nowrap">
      <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-full border-2', need.urgent ? 'border-stamp bg-stamp' : 'border-field')} />
      <div className="min-w-0 flex-1 basis-3/4 break-words sm:basis-0">
        <span className="block text-ink-muted">{need.poolName}</span>
        <span className={need.urgent ? 'font-semibold' : undefined}>
          {need.urgent && <span className="sr-only">Urgent:</span>}
          {need.urgent && ' '}
          {need.text}{need.at && <> <LocalTime at={need.at} />.</>}
        </span>
      </div>
      <Button asChild variant={need.urgent ? 'default' : 'outline'} className="ml-[1.375rem] sm:ml-0">
        <Link href={need.href} aria-label={`${need.action}: ${need.poolName}. ${need.text}`}>{need.action}</Link>
      </Button>
    </li>
  )
}

function Organization({ org }: { org: HomeOrg }) {
  return (
    <section aria-label={org.name}>
      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-rule bg-paper-shade px-4 py-3 sm:px-6">
          <div className="min-w-0 flex-1 basis-full sm:basis-0">
            <h3 className="text-lg font-bold">
              <Link href={`/orgs/${org.id}`} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline md:min-h-0">{org.name}</Link>
            </h3>
            <p className="text-sm text-ink-muted">Admins: {org.admins.join(', ') || 'nobody'}</p>
          </div>
          <Button asChild variant="outline"><Link href={`/orgs/${org.id}/members`} aria-label={`People in ${org.name}`}>People</Link></Button>
          <CreatePoolButton orgId={org.id} label="New pool" variant="outline" />
        </div>
        {org.pools.length === 0
          ? <p className="px-4 py-5 text-sm text-ink-muted sm:px-6">No pools yet.</p>
          : <ul className="divide-y divide-rule">{org.pools.map((p) => <HomePoolRow key={p.id} pool={p} orgId={org.id} />)}</ul>}
        {org.archived.length > 0 && (
          <details className="border-t border-rule px-4 text-sm sm:px-6">
            <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ledger underline underline-offset-4">{count(org.archived.length, 'archived pool')}</summary>
            <ul className="pb-2">
              {org.archived.map((p) => (
                <li key={p.id}><Link href={`/pools/${p.id}`} className="inline-flex min-h-11 items-center underline decoration-rule-strong underline-offset-4 hover:decoration-ink md:min-h-8">{p.name}</Link></li>
              ))}
            </ul>
          </details>
        )}
      </Card>
    </section>
  )
}

function Check({ name, problem, children }: { name: string; problem: boolean; children: ReactNode }) {
  return (
    <li className="py-3">
      <p className="flex justify-between gap-3 font-semibold">
        {name}
        <span className={problem ? 'text-stamp' : 'text-ledger'}>{problem ? 'Problem' : 'Working'}</span>
      </p>
      <div className="text-ink-muted">{children}</div>
    </li>
  )
}

function Health({ scores, unsentEmails }: Pick<Home, 'scores' | 'unsentEmails'>) {
  return (
    <ul className="divide-y divide-rule border-y border-rule">
      <Check name="Scores" problem={scores.some((s) => s.problem)}>
        {scores.length === 0 && <span>No pool takes scores from ESPN right now.</span>}
        {scores.map((s) => (
          <span key={s.poolId} className="block">
            {s.poolName}: {s.problem ? 'the last check failed' : s.at ? <>checked <LocalTime at={s.at} as="weekday" /></> : 'not checked yet'}
          </span>
        ))}
      </Check>
      <Check name="Emails" problem={unsentEmails > 0}>
        {unsentEmails > 0 ? `${count(unsentEmails, 'email')} did not go out.` : 'Every email went out.'}
      </Check>
    </ul>
  )
}

export function SiteHome({ home, now }: { home: Home; now: string }) {
  const { needs, moments, orgs, scores, unsentEmails, changes } = home
  const running = orgs.flatMap((o) => o.pools).filter((p) => p.step !== 'finished').length
  const top = needs.length === 0 ? 'All clear' : `${count(needs.length, 'thing')} need${needs.length === 1 ? 's' : ''} you`
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-5xl leading-none">Home</h1>
        <p className="mt-2 text-ink-muted">{`${top}. ${count(running, 'pool')} running in ${count(orgs.length, 'organization')}.`}</p>
      </div>

      {/* Two columns from lg: the pools run down the left beside the checks and the search */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] lg:grid-rows-[auto_auto_auto_1fr] lg:items-start">
        <Panel title="Needs you">
          {needs.length === 0
            ? <p className="text-ink-muted">Nothing needs you right now.</p>
            : <ul className="divide-y divide-rule border-y border-rule">{needs.map((n) => <NeedLine key={`${n.poolId} ${n.text}`} need={n} />)}</ul>}
        </Panel>
        <Panel title="Coming up"><ComingUp moments={moments} now={now} /></Panel>

        <Panel title="Find anyone" className="min-w-0 lg:col-start-2 lg:row-start-3"><FindAnyone /></Panel>

        <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-span-3 lg:row-start-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-3xl leading-none">Pools</h2>
            <CreateOrgButton label="New organization" variant="outline" />
          </div>
          {orgs.map((org) => <Organization key={org.id} org={org} />)}
        </div>
        <Panel title="Latest changes" className="min-w-0 lg:col-start-2 lg:row-start-4"><LatestChanges changes={changes} /></Panel>
        <Panel title="Is it working?" className="lg:col-start-2 lg:row-start-2"><Health scores={scores} unsentEmails={unsentEmails} /></Panel>
      </div>
    </div>
  )
}
