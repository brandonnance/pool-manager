'use client'

import { Figures, NeedsYou, Overview, ShareLink, TopList } from '@/components/pools/overview'
import { PoolTabs, usePoolTab, type PoolManage } from '@/components/pools/pool-tabs'
import { Button } from '@/components/ui/button'
import type { BowlDashboardData } from '@/lib/data/bowl'
import { plain } from '@/lib/bowl/board-view'
import { beforeLock } from '@/lib/bowl/entry-rules'
import { gameDone } from '@/lib/bowl/scoring'
import { countedScoreGames } from '@/lib/bowl/sync'
import { askedNeeds, bowlNeeds } from '@/lib/pools/needs-you'
import type { StatusView } from '@/lib/pools/status-view'
import { BowlEntrantsCard } from './bowl-entrants-card'
import { BowlGamesCard } from './bowl-games-card'
import { BowlSeedsCard } from './bowl-seeds-card'
import { BowlSettingsCard } from './bowl-settings-card'

interface Props {
  data: BowlDashboardData
  /** What has to happen before entries can open */
  blockers: StatusView['blockers']
  manage: PoolManage
}

/** A Bowl Buster pool's page for its commissioner. */
export function BowlContent({ data, blockers, manage: { header, step, details, whoRuns, asked } }: Props) {
  const { tab, setTab, goTo, show } = usePoolTab()
  const { bowlPool, poolStatus, games, entryCount, entrants, owed, top } = data

  // The same test the notice route refuses on: once it fails, no notice can go.
  const picksLocked = !beforeLock(bowlPool, poolStatus, new Date())
  const needs = [...askedNeeds(step, asked), ...bowlNeeds({ step, blockers, games, syncError: bowlPool.last_sync_error, entrants, picksLocked })]
  const entries = entrants.flatMap(e => e.entries)
  const verified = entries.filter(e => e.verified).length
  const path = `/bowls/${bowlPool.public_slug}`

  const seeds = (
    <BowlSeedsCard
      key={`${JSON.stringify(bowlPool.playoff_seeds)}|${bowlPool.seeds_confirmed}`}
      bowlPool={bowlPool}
      games={games}
      entryCount={entryCount}
    />
  )

  return (
    <PoolTabs tab={tab} onTab={setTab} header={header} tabs={[
      {
        key: 'overview', label: 'Overview', content: (
          <Overview
            main={<>
              <NeedsYou needs={needs} onGo={goTo} />
              <TopList
                title={step === 'finished' ? 'Final standings' : 'Standings'}
                rows={(top ?? []).map(r => ({ key: r.id, place: r.place, name: r.name, value: plain(r.total) }))}
                empty={top ? 'Standings start with the first game.' : 'The standings could not be read just now. Reload this page.'}
              >
                {top && top.length > 0 && (
                  <Button asChild variant="outline"><a href={path} target="_blank" rel="noopener">See the full leaderboard</a></Button>
                )}
              </TopList>
            </>}
            side={<>
              <ShareLink path={path}>People fill out their sheet here. After the lock it shows the leaderboard.</ShareLink>
              <Figures figures={[[entryCount, 'Entries'], [verified, 'Verified'], [countedScoreGames(games).filter(gameDone).length, 'Games final']]} />
            </>}
          />
        ),
      },
      {
        key: 'entries', label: 'Entries', count: step === 'finished' ? 0 : entries.length - verified, content: (
          <BowlEntrantsCard bowlPoolId={bowlPool.id} entryCount={entryCount} entrants={entrants} owed={owed} picksLocked={picksLocked} show={show} />
        ),
      },
      {
        key: 'games', label: 'Games', count: needs.filter(n => n.tab === 'games').length, content: <>
          {/* The seeds lead while they hold up opening; once confirmed they are only looked up */}
          {!bowlPool.seeds_confirmed && seeds}
          <BowlGamesCard bowlPool={bowlPool} games={games} entryCount={entryCount} />
          {bowlPool.seeds_confirmed && seeds}
        </>,
      },
      {
        key: 'settings', label: 'Settings', count: step === 'finished' ? 0 : asked, content: <>
          <BowlSettingsCard bowlPool={bowlPool} poolStatus={poolStatus} />
          {details}
          {whoRuns}
        </>,
      },
    ]} />
  )
}
