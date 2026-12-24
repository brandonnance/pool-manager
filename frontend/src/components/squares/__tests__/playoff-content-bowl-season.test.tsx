import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PlayoffContent } from '../playoff-content'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

// Realtime channel + the queries child panels make on mount
vi.mock('@/lib/supabase/client', () => {
  const channel = { on: () => channel, subscribe: () => channel }
  const query: Record<string, unknown> = {}
  Object.assign(query, {
    select: () => query,
    eq: () => query,
    not: () => query,
    in: () => query,
    order: () => query,
    then: (resolve: (v: { data: never[]; error: null }) => void) => resolve({ data: [], error: null }),
  })
  return {
    createClient: () => ({
      channel: () => channel,
      removeChannel: vi.fn(),
      from: () => query,
    }),
  }
})

const baseProps = {
  sqPoolId: 'sq-1',
  poolId: 'pool-1',
  publicSlug: 'bowl-season',
  reverseScoring: true,
  gridSize: 10 as const,
  mode: 'full_playoff',
  poolStatus: 'draft',
  squares: [],
  games: [],
  winners: [],
  manage: { header: null, step: 'accepting' as const, details: null, whoRuns: null, asked: 0 },
}

describe('PlayoffContent: bowl-season pool with no games yet', () => {
  it('says the games will be added, before numbers are locked', () => {
    render(
      <PlayoffContent {...baseProps} eventType="custom" numbersLocked={false} rowNumbers={null} colNumbers={null} />
    )
    expect(screen.getByText('No games yet')).toBeInTheDocument()
    expect(screen.getByText(/the games will be added here/i)).toBeInTheDocument()
  })

  it('still says so after numbers are locked', () => {
    render(
      <PlayoffContent
        {...baseProps}
        eventType="custom"
        poolStatus="locked"
        numbersLocked
        rowNumbers={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]}
        colNumbers={[9, 8, 7, 6, 5, 4, 3, 2, 1, 0]}
      />
    )
    expect(screen.getByText(/the games will be added here/i)).toBeInTheDocument()
  })

  it('promises neither bowls nor the playoff before games are loaded, and shows the playoff legend', () => {
    render(
      <PlayoffContent {...baseProps} eventType="custom" numbersLocked={false} rowNumbers={null} colNumbers={null} />
    )
    expect(screen.getByText('College Football Postseason, 10×10 grid')).toBeInTheDocument()
    expect(screen.getByText('Championship (circled)')).toBeInTheDocument()
    expect(screen.getByText('Championship half')).toBeInTheDocument()
    expect(screen.queryByText('Bowl game')).not.toBeInTheDocument()
    expect(screen.queryByText('Wild card')).not.toBeInTheDocument()
  })

  const collegeGame = (id: string, round: string, name: string) => ({
    id,
    game_name: name,
    home_team: 'TBD',
    away_team: 'TBD',
    home_score: null,
    away_score: null,
    halftime_home_score: null,
    halftime_away_score: null,
    round,
    status: 'scheduled',
    pays_halftime: round === 'cfp_final',
    display_order: 1,
    espn_game_id: id,
    current_period: null,
    current_clock: null,
    game_time: '2099-01-10T00:30:00Z',
    included: true,
  })

  it('a pool loaded with only playoff games reads as a College Football Playoff pool', () => {
    render(
      <PlayoffContent
        {...baseProps}
        eventType="custom"
        numbersLocked={false}
        rowNumbers={null}
        colNumbers={null}
        games={[collegeGame('sf', 'cfp_sf', 'Orange Bowl'), collegeGame('f', 'cfp_final', 'National Championship')]}
      />
    )
    expect(screen.getByText('College Football Playoff, 10×10 grid')).toBeInTheDocument()
    expect(screen.queryByText('Bowl game')).not.toBeInTheDocument()
    expect(screen.queryByText(/^Bowl Season/)).not.toBeInTheDocument()
  })

  it('a pool that counts a bowl reads as a bowl-season pool, with the bowl colour in the legend', () => {
    render(
      <PlayoffContent
        {...baseProps}
        eventType="custom"
        numbersLocked={false}
        rowNumbers={null}
        colNumbers={null}
        games={[collegeGame('b', 'cfb_bowl', 'Rate Bowl'), collegeGame('f', 'cfp_final', 'National Championship')]}
      />
    )
    expect(screen.getByText('Bowl Season, 10×10 grid')).toBeInTheDocument()
    expect(screen.getByText('Bowl game')).toBeInTheDocument()
    expect(screen.queryByText('Championship half')).not.toBeInTheDocument()
  })

  it('shows all 100 squares open for assigning', () => {
    window.history.replaceState(null, '', '/?tab=entries')
    render(
      <PlayoffContent {...baseProps} eventType="custom" numbersLocked={false} rowNumbers={null} colNumbers={null} />
    )
    expect(screen.getAllByRole('button', { name: /click to assign/i })).toHaveLength(100)
    window.history.replaceState(null, '', '/')
  })
})

describe('PlayoffContent: existing pool types are unchanged', () => {
  it('an NFL playoff pool keeps its label and legend and shows no bowl-season notice', () => {
    render(
      <PlayoffContent {...baseProps} eventType="nfl_playoffs" numbersLocked={false} rowNumbers={null} colNumbers={null} />
    )
    expect(screen.getByText('NFL Playoffs, 10×10 grid')).toBeInTheDocument()
    expect(screen.getByText('Wild card')).toBeInTheDocument()
    expect(screen.queryByText(/the games will be added here/i)).not.toBeInTheDocument()
  })

  it('a March Madness pool is labelled March Madness', () => {
    render(
      <PlayoffContent {...baseProps} eventType="march_madness" numbersLocked={false} rowNumbers={null} colNumbers={null} />
    )
    expect(screen.getByText('March Madness, 10×10 grid')).toBeInTheDocument()
    expect(screen.getByText('Round of 64')).toBeInTheDocument()
  })
})
