import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render } from '@testing-library/react'

/**
 * The public page's winners and score-change subscriptions are filtered on the
 * server to this pool's games, so a viewer no longer receives every pool's rows.
 */

const bindings: Array<{ channel: string; config: Record<string, unknown> }> = []

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    channel: (name: string) => {
      const channel = {
        on: (_type: string, config: Record<string, unknown>) => {
          bindings.push({ channel: name, config })
          return channel
        },
        subscribe: () => channel,
      }
      return channel
    },
    removeChannel: vi.fn(),
  }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/hooks/use-score-refresh', () => ({ useScoreRefresh: vi.fn() }))

import { PublicRealtimeGames } from '../public-realtime-games'
import { PublicRealtimeGrid } from '../public-realtime-grid'

const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

function game(id: string) {
  return {
    id,
    game_name: `Game ${id}`,
    home_team: 'Home',
    away_team: 'Away',
    home_score: null,
    away_score: null,
    halftime_home_score: null,
    halftime_away_score: null,
    q1_home_score: null,
    q1_away_score: null,
    q3_home_score: null,
    q3_away_score: null,
    status: 'scheduled',
    round: 'wild_card',
    current_period: null,
    current_clock: null,
    pays_halftime: false,
    display_order: 1,
    game_time: null,
    included: true,
  }
}

function renderGames(ids: string[]) {
  return render(
    <PublicRealtimeGames
      sqPoolId="sp"
      initialGames={ids.map(game)}
      initialWinners={[]}
      initialScoreChanges={[]}
      initialSquares={[]}
      rowNumbers={digits}
      colNumbers={digits}
      reverseScoring={false}
      scoringMode="score_change"
      eventType="nfl_playoffs"
    />
  )
}

function renderGrid(ids: string[]) {
  return render(
    <PublicRealtimeGrid
      sqPoolId="sp"
      initialSquares={[]}
      initialGames={ids.map((id) => ({ id, round: 'wild_card', home_score: null, away_score: null, status: 'scheduled' }))}
      initialWinners={[]}
      rowNumbers={digits}
      colNumbers={digits}
      numbersLocked
      reverseScoring={false}
      homeTeamLabel="Home"
      awayTeamLabel="Away"
      legendMode="full_playoff"
    />
  )
}

const on = (channel: string) => bindings.filter((b) => b.channel === channel).map((b) => b.config)

beforeEach(() => {
  bindings.length = 0
})
afterEach(cleanup)

describe('public squares realtime filters', () => {
  it('games list: winners and score changes arrive for this pool only', () => {
    renderGames(['g1', 'g2'])
    for (const [channel, table] of [
      ['public-winners-sp', 'sq_winners'],
      ['public-score-changes-sp', 'sq_score_changes'],
    ]) {
      expect(on(channel)).toEqual([
        { event: 'INSERT', schema: 'public', table, filter: 'sq_game_id=in.(g1,g2)' },
        { event: 'UPDATE', schema: 'public', table, filter: 'sq_game_id=in.(g1,g2)' },
        { event: 'DELETE', schema: 'public', table },
      ])
    }
  })

  it('grid: winners arrive for this pool only', () => {
    renderGrid(['g1'])
    expect(on('public-winners-grid-sp')).toEqual([
      { event: 'INSERT', schema: 'public', table: 'sq_winners', filter: 'sq_game_id=in.(g1)' },
      { event: 'UPDATE', schema: 'public', table: 'sq_winners', filter: 'sq_game_id=in.(g1)' },
      { event: 'DELETE', schema: 'public', table: 'sq_winners' },
    ])
  })

  it('grid: a pool with no games does not listen for winners at all', () => {
    renderGrid([])
    expect(on('public-winners-grid-sp')).toEqual([])
  })

  it('more than 100 games: the whole table, unfiltered, as before', () => {
    const many = Array.from({ length: 101 }, (_, i) => `g${i}`)
    renderGames(many)
    expect(on('public-winners-sp')).toEqual([{ event: '*', schema: 'public', table: 'sq_winners' }])
    expect(on('public-score-changes-sp')).toEqual([{ event: '*', schema: 'public', table: 'sq_score_changes' }])
  })
})
