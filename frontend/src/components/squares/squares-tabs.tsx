'use client'

import type { ReactNode } from 'react'
import { Figures, NeedsYou, Overview, ShareLink, TopList } from '@/components/pools/overview'
import { PoolTabs, usePoolTab } from '@/components/pools/pool-tabs'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { squaresNeeds, unverifiedPeople } from '@/lib/pools/needs-you'
import type { PoolStep } from '@/lib/pools/pool-step'
import { gameCounts } from '@/lib/squares/bowl-season'
import { GridPeopleCard } from './grid-people-card'
import type { Square } from './squares-grid'

/** What a commissioner's page has and a member's does not: the pool's name and status strip, for the tabs to go under. */
export interface SquaresManage { header: ReactNode; step: PoolStep }

interface Props extends SquaresManage {
  publicSlug: string | null
  numbersLocked: boolean
  finished: boolean
  /** Live: the page follows every change to the grid */
  squares: Square[]
  onVerified: (ids: string[], verified: boolean) => void
  games: Array<{ status: string | null; game_time?: string | null; included?: boolean | null }>
  /** Most wins first */
  wins: Array<{ name: string; total: number; detail?: string | null }>
  grid: ReactNode
  /** The games, or null until there is something to show */
  gamesCard: ReactNode | null
  /** Said on the Games tab while there is no card */
  gamesNote: string
  settings: ReactNode
  onAdd: () => void
}

/** The commissioner's tabs of a Squares pool, the same for one game and for many. */
export function SquaresTabs({ header, step, publicSlug, numbersLocked, finished, squares, onVerified, games, wins, grid, gamesCard, gamesNote, settings, onAdd }: Props) {
  const { tab, setTab, goTo, show } = usePoolTab()
  const needs = squaresNeeds({ step, hasLink: !!publicSlug, numbersLocked, squares, games }, new Date())
  const named = squares.filter((s) => s.participant_name)
  const place = (total: number) => `${wins.filter((w) => w.total === total).length > 1 ? 'T' : ''}${1 + wins.filter((w) => w.total > total).length}`

  return (
    <PoolTabs tab={tab} onTab={setTab} header={header} tabs={[
      {
        key: 'overview', label: 'Overview', content: (
          <Overview
            main={<>
              <NeedsYou needs={needs} onGo={goTo} />
              <TopList
                title={step === 'finished' ? 'Final standings' : 'Standings'}
                empty="Standings start with the first game."
                rows={wins.map((w) => ({
                  key: w.name, name: w.name, place: place(w.total),
                  value: <>{w.total} {w.total === 1 ? 'win' : 'wins'}{w.detail && <span className="block text-xs font-normal text-ink-muted">{w.detail}</span>}</>,
                }))}
              />
            </>}
            side={<>
              <ShareLink path={publicSlug ? `/view/${publicSlug}` : null}>Everyone sees the grid here. No account needed.</ShareLink>
              <Figures figures={[[named.length, 'Squares taken'], [named.filter((s) => s.verified).length, 'Verified'], [gameCounts(games).final, 'Games final']]} />
            </>}
          />
        ),
      },
      {
        key: 'entries', label: 'Grid', count: step === 'finished' ? 0 : unverifiedPeople(squares), content: <>
          {grid}
          <GridPeopleCard squares={squares} onVerified={onVerified} show={show} onAdd={finished || named.length >= 100 ? undefined : onAdd} />
        </>,
      },
      {
        key: 'games', label: 'Games', count: needs.filter((n) => n.tab === 'games').length, content: gamesCard ?? (
          <Card>
            <CardHeader><CardTitle className="text-base">Games</CardTitle></CardHeader>
            <CardContent className="text-sm text-ink-muted">{gamesNote}</CardContent>
          </Card>
        ),
      },
      { key: 'settings', label: 'Settings', content: settings },
    ]} />
  )
}
