'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ENTRY_FILTERS, type EntryFilter, type Need, type PoolTabKey } from '@/lib/pools/needs-you'
import type { PoolStep } from '@/lib/pools/pool-step'

const KEYS: readonly string[] = ['overview', 'entries', 'games', 'settings'] satisfies PoolTabKey[]

/** What a commissioner's page has and a member's does not, the same for every pool type. The page builds it. */
export interface PoolManage {
  /** The pool's name and status strip, for the tabs to go under */
  header: ReactNode
  step: PoolStep
  /** The "Name and organization" card, for the Settings tab */
  details: ReactNode
  /** The "Who runs this pool" card, for the Settings tab */
  whoRuns: ReactNode
  /** How many wait for a yes to help run the pool */
  asked: number
}

/**
 * What a list was asked to show: some of its people ("See who"), or one, by the id the list knows them by.
 * A new object for each press, so a second press counts too.
 */
export interface Show { only?: EntryFilter; person?: string }

/**
 * The open tab, kept in the address (`?tab=games`) so a reload stays where it was. Changing it loads
 * nothing. `goTo` follows a "Needs you" line: its tab, and its filter through `show`. A link from the
 * home page brings the filter or the person in the address (`&show=unverified`, `&person=<id>`), for the
 * first look only.
 */
export function usePoolTab() {
  const params = useSearchParams()
  const asked = params.get('tab')
  const [tab, setOpen] = useState<PoolTabKey>(asked && KEYS.includes(asked) ? (asked as PoolTabKey) : 'overview')
  const [show, setShow] = useState<Show | null>(() => {
    const only = ENTRY_FILTERS.find((f) => f === params.get('show'))
    const person = params.get('person')
    return only ? { only } : person ? { person } : null
  })
  const setTab = (next: PoolTabKey) => {
    setOpen(next)
    const url = new URL(window.location.href)
    url.searchParams.delete('show')
    url.searchParams.delete('person')
    if (next === 'overview') url.searchParams.delete('tab')
    else url.searchParams.set('tab', next)
    window.history.replaceState(null, '', url)
  }
  const goTo = (need: Need) => {
    if (need.only) setShow({ only: need.only })
    setTab(need.tab)
  }
  return { tab, setTab, goTo, show }
}

/** Runs `apply` once for each `show` that comes in: the list turns its own filter on and stays in charge of it. */
export function useShow(show: Show | null | undefined, apply: (show: Show) => void) {
  const [seen, setSeen] = useState<Show | null>(null)
  if (show && show !== seen) {
    setSeen(show)
    apply(show)
  }
}

export interface PoolTab {
  key: PoolTabKey
  label: string
  /** How many things wait on this tab; none, no number */
  count?: number
  content: ReactNode
}

interface Props {
  tab: PoolTabKey
  onTab: (tab: PoolTabKey) => void
  /** The pool's name and status strip: the tabs are the last row of the same sheet */
  header: ReactNode
  tabs: PoolTab[]
}

/**
 * A commissioner's pool page: the header sheet with its tabs, then the open tab. Every panel stays
 * mounted, so typed text, filters and a running send survive a change of tab.
 */
export function PoolTabs({ tab, onTab, header, tabs }: Props) {
  const panels = useRef<HTMLDivElement>(null)

  // A button that opens another tab goes out of sight with its own: take the keyboard along
  useEffect(() => {
    if (document.activeElement?.closest('[role=tabpanel][hidden]')) {
      panels.current?.querySelector<HTMLElement>('[role=tabpanel]:not([hidden])')?.focus()
    }
  }, [tab])

  return (
    <Tabs value={tab} onValueChange={(next) => onTab(next as PoolTabKey)}>
      <Card className="mb-6 gap-0 pb-0">
        <CardContent className="p-4 sm:p-6">{header}</CardContent>
        {/* On a phone the four tabs share the width, so none is ever off-screen */}
        <TabsList aria-label="Pool pages" className="flex h-12 w-full justify-start gap-0 border-b-0 border-t sm:px-3 md:h-12">
          {tabs.map(({ key, label, count = 0 }) => (
            <TabsTrigger key={key} value={key} className="flex-1 px-1 sm:flex-none sm:px-4 sm:text-base">
              {label}
              {count > 0 && (
                <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1.5 text-xs font-bold tabular-nums text-paper">
                  {count}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </Card>
      <div ref={panels}>
        {tabs.map(({ key, content }) => (
          <TabsContent key={key} value={key} forceMount hidden={key !== tab} className="mt-0 space-y-6">{content}</TabsContent>
        ))}
      </div>
    </Tabs>
  )
}
