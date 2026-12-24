import { cloneElement } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'

/**
 * The public page's winners and score-change subscriptions are filtered on the
 * server to this pool's games, so a viewer no longer receives every pool's rows.
 */

const bindings: Array<{ channel: string; config: Record<string, unknown> }> = []
const removed: string[] = []
let onGame: (payload: unknown) => void = () => {}
const refresh = vi.fn()
const router = { refresh }

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    channel: (name: string) => {
      const channel = {
        name,
        on: (_type: string, config: Record<string, unknown>, handler: (payload: unknown) => void) => {
          if (config.table === 'sq_games') onGame = handler
          bindings.push({ channel: name, config })
          return channel
        },
        subscribe: () => channel,
      }
      return channel
    },
    removeChannel: (channel: { name: string }) => {
      removed.push(channel.name)
    },
  }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/hooks/use-score-refresh', () => ({ useScoreRefresh: vi.fn() }))

import { PublicRealtimeGames } from '../public-realtime-games'
import { PublicRealtimeGrid } from '../public-realtime-grid'
import { useScoreRefresh } from '@/hooks/use-score-refresh'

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

function gamesList(ids: string[], refreshesScores?: boolean) {
  return (
    <PublicRealtimeGames
      sqPoolId="sp"
      initialGames={ids.map(game)}
      initialWinners={[]}
      initialScoreChanges={[]}
      initialSquares={[]}
      rowNumbers={digits}
      colNumbers={digits}
      gridSize={10}
      reverseScoring={false}
      scoringMode="score_change"
      winMoments={['final']}
      eventType="nfl_playoffs"
      refreshesScores={refreshesScores}
    />
  )
}
const renderGames = (ids: string[], refreshesScores?: boolean) => render(gamesList(ids, refreshesScores))

function grid(ids: string[]) {
  return (
    <PublicRealtimeGrid
      sqPoolId="sp"
      initialSquares={[]}
      initialGames={ids.map((id) => ({ id, round: 'wild_card', home_score: null, away_score: null, status: 'scheduled' }))}
      initialWinners={[]}
      rowNumbers={digits}
      colNumbers={digits}
      gridSize={10}
      numbersLocked
      reverseScoring={false}
      homeTeamLabel="Home"
      awayTeamLabel="Away"
      legendMode="full_playoff"
    />
  )
}
const renderGrid = (ids: string[]) => render(grid(ids))

const on = (channel: string) => bindings.filter((b) => b.channel === channel).map((b) => b.config)

beforeEach(() => {
  bindings.length = 0
  removed.length = 0
  vi.mocked(useScoreRefresh).mockClear()
})
afterEach(cleanup)

describe('when a one-game pool kicks off', () => {
  it('the page reads the rule again: it could change until now', () => {
    vi.useFakeTimers()
    refresh.mockClear()
    render(cloneElement(gamesList(['g1']), { initialGames: [{ ...game('g1'), round: 'single_game' }] }))
    act(() => onGame({ eventType: 'UPDATE', new: { ...game('g1'), round: 'single_game', status: 'in_progress' } }))
    act(() => { vi.advanceTimersByTime(2000) })
    expect(refresh).toHaveBeenCalledTimes(1)
    act(() => onGame({ eventType: 'UPDATE', new: { ...game('g1'), round: 'single_game', status: 'in_progress', home_score: 7 } }))
    act(() => { vi.advanceTimersByTime(2000) })
    expect(refresh).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})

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

// A page refresh (router.refresh) hands the components new arrays of the same games:
// the channels stay open, and only a different set of games reopens them
describe('public squares realtime channels across a page refresh', () => {
  it('games list: the same games again keep the winners and score-change channels', () => {
    const { rerender } = renderGames(['g1', 'g2'])
    const before = bindings.length
    rerender(gamesList(['g1', 'g2']))
    expect(removed).toEqual([])
    expect(bindings.length).toBe(before)

    rerender(gamesList(['g1', 'g2', 'g3']))
    expect(removed).toEqual(expect.arrayContaining(['public-winners-sp', 'public-score-changes-sp']))
    expect(on('public-winners-sp').at(-1)).toEqual({ event: 'DELETE', schema: 'public', table: 'sq_winners' })
    expect(on('public-winners-sp')).toContainEqual({
      event: 'INSERT',
      schema: 'public',
      table: 'sq_winners',
      filter: 'sq_game_id=in.(g1,g2,g3)',
    })
  })

  it('grid: the same games again keep the winners channel', () => {
    const { rerender } = renderGrid(['g1'])
    rerender(grid(['g1']))
    expect(removed).toEqual([])
    expect(on('public-winners-grid-sp')).toHaveLength(3)
  })
})

// The page decides whether the open page keeps asking the server for ESPN scores
// (`refreshesScoresOnView`: never a single-game or completed pool)
describe('public games list: asking for ESPN scores while open', () => {
  const enabled = () => vi.mocked(useScoreRefresh).mock.calls.map(([, options]) => options.enabled)

  it('asks only when the page says the pool refreshes from ESPN', () => {
    renderGames(['g1'], true)
    expect(enabled()).toEqual([true])
  })

  it('does not ask for a completed or single-game pool (the page passes false)', () => {
    renderGames(['g1'], false)
    expect(enabled()).toEqual([false])
  })

  it('does not ask when the page says nothing', () => {
    renderGames(['g1'])
    expect(enabled()).toEqual([false])
  })
})
