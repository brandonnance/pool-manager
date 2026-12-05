'use client'

import type { BowlDashboardData } from '@/lib/data/bowl'
import { BowlGamesCard } from './bowl-games-card'

interface Props {
  data: BowlDashboardData
  poolName: string
}

/** Commissioner dashboard for a Bowl Buster pool. One sheet per section; later tasks add more. */
export function BowlContent({ data, poolName }: Props) {
  return (
    <div className="space-y-6" aria-label={`${poolName} commissioner tools`}>
      <BowlGamesCard bowlPool={data.bowlPool} games={data.games} entryCount={data.entryCount} />
    </div>
  )
}
