'use client'

import type { BowlDashboardData } from '@/lib/data/bowl'
import { beforeLock } from '@/lib/bowl/entry-rules'
import { BowlEntrantsCard } from './bowl-entrants-card'
import { BowlGamesCard } from './bowl-games-card'
import { BowlSeedsCard } from './bowl-seeds-card'
import { BowlSettingsCard } from './bowl-settings-card'

interface Props {
  data: BowlDashboardData
  poolName: string
}

/** Commissioner dashboard for a Bowl Buster pool. One sheet per section. */
export function BowlContent({ data, poolName }: Props) {
  return (
    <section className="space-y-6" aria-label={`${poolName} commissioner tools`}>
      {/* Settings and Entries first: the public link, the open/close switch and the people are what
          a commissioner reaches for day to day, and on a phone the schedule below them is some forty
          games long. Schedule and seeds are setup, done once. */}
      <BowlSettingsCard
        bowlPool={data.bowlPool}
        games={data.games}
        poolStatus={data.poolStatus}
        entryCount={data.entryCount}
        finish={data.finish}
      />
      <BowlEntrantsCard
        bowlPoolId={data.bowlPool.id}
        entryCount={data.entryCount}
        entrants={data.entrants}
        owed={data.owed}
        // The same test the notice route refuses on: once it fails, no notice can go.
        picksLocked={!beforeLock(data.bowlPool, data.poolStatus, new Date())}
      />
      <BowlGamesCard bowlPool={data.bowlPool} games={data.games} entryCount={data.entryCount} />
      <BowlSeedsCard
        key={`${JSON.stringify(data.bowlPool.playoff_seeds)}|${data.bowlPool.seeds_confirmed}`}
        bowlPool={data.bowlPool}
        games={data.games}
        entryCount={data.entryCount}
      />
    </section>
  )
}
