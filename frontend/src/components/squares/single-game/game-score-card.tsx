'use client'

import { Badge } from '@/components/ui/badge'
import { latestQuarterScore, type Moment } from '@/lib/squares/win-moments'
import { MomentScores } from '../moment-scores'
import type { SqGame } from './types'

// Simple Game Score Display Component
export function SimpleGameScoreCard({
  game,
  scoringMode,
  winMoments,
}: {
  game: SqGame
  scoringMode: string
  winMoments: Moment[]
}) {
  const isFinal = game.status === 'final'
  const isLive = game.status === 'in_progress'

  // Quarters are typed in one by one, so show the latest; with every score the game's own score is it
  const latest = scoringMode === 'quarter' ? latestQuarterScore(game) : null
  const displayHomeScore = scoringMode === 'quarter' ? latest?.home ?? null : game.home_score
  const displayAwayScore = scoringMode === 'quarter' ? latest?.away ?? null : game.away_score
  const hasScores = displayHomeScore !== null && displayAwayScore !== null

  return (
    <div className="bg-muted/30 rounded-lg p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-medium">{game.game_name}</span>
        <div className="flex items-center gap-2">
          {isLive && latest?.period && (
            <span className="text-xs text-muted-foreground">{latest.period}</span>
          )}
          <Badge variant={isFinal ? 'secondary' : isLive ? 'default' : 'outline'}>
            {isFinal ? 'Final' : isLive ? 'Live' : 'Scheduled'}
          </Badge>
        </div>
      </div>
      <div className="flex items-center justify-center gap-4">
        <div className="text-center flex-1">
          <div className="text-sm font-medium truncate">{game.away_team}</div>
          <div className="text-3xl font-bold tabular-nums mt-1">
            {hasScores ? displayAwayScore : '-'}
          </div>
        </div>
        <div className="text-muted-foreground">@</div>
        <div className="text-center flex-1">
          <div className="text-sm font-medium truncate">{game.home_team}</div>
          <div className="text-3xl font-bold tabular-nums mt-1">
            {hasScores ? displayHomeScore : '-'}
          </div>
        </div>
      </div>
      {scoringMode === 'quarter' && (
        <MomentScores game={game} moments={winMoments} labelClassName="text-muted-foreground" scoreClassName="font-mono" />
      )}
    </div>
  )
}
