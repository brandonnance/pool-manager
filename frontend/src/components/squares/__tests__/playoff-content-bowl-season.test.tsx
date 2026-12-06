import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PlayoffContent } from '../playoff-content'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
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
  mode: 'full_playoff',
  poolStatus: 'draft',
  squares: [],
  games: [],
  winners: [],
  isCommissioner: true,
}

describe('PlayoffContent: bowl-season pool with no games yet', () => {
  it('says the games will be added, before numbers are locked', () => {
    render(
      <PlayoffContent {...baseProps} eventType="custom" numbersLocked={false} rowNumbers={null} colNumbers={null} />
    )
    expect(screen.getByText('No games yet')).toBeInTheDocument()
    expect(screen.getByText(/bowl games and playoff games will be added here/i)).toBeInTheDocument()
  })

  it('still says so after numbers are locked, and offers no Complete Pool button', () => {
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
    expect(screen.getByText(/bowl games and playoff games will be added here/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /complete pool/i })).not.toBeInTheDocument()
    expect(screen.getByText(/can be completed once its games are added/i)).toBeInTheDocument()
  })

  it('labels the pool Bowl Season and shows the bowl-season legend', () => {
    render(
      <PlayoffContent {...baseProps} eventType="custom" numbersLocked={false} rowNumbers={null} colNumbers={null} />
    )
    expect(screen.getByText('Bowl Season')).toBeInTheDocument()
    expect(screen.getByText('Bowl game')).toBeInTheDocument()
    expect(screen.getByText('Championship (circled)')).toBeInTheDocument()
    expect(screen.queryByText('Wild card')).not.toBeInTheDocument()
  })

  it('shows all 100 squares open for assigning', () => {
    render(
      <PlayoffContent {...baseProps} eventType="custom" numbersLocked={false} rowNumbers={null} colNumbers={null} />
    )
    expect(screen.getAllByRole('button', { name: /click to assign/i })).toHaveLength(100)
  })
})

describe('PlayoffContent: existing pool types are unchanged', () => {
  it('an NFL playoff pool keeps its label and legend and shows no bowl-season notice', () => {
    render(
      <PlayoffContent {...baseProps} eventType="nfl_playoffs" numbersLocked={false} rowNumbers={null} colNumbers={null} />
    )
    expect(screen.getByText('NFL Playoffs')).toBeInTheDocument()
    expect(screen.getByText('Wild card')).toBeInTheDocument()
    expect(screen.queryByText(/bowl games and playoff games will be added/i)).not.toBeInTheDocument()
  })

  it('a March Madness pool is labelled March Madness', () => {
    render(
      <PlayoffContent {...baseProps} eventType="march_madness" numbersLocked={false} rowNumbers={null} colNumbers={null} />
    )
    expect(screen.getByText('March Madness')).toBeInTheDocument()
    expect(screen.getByText('Round of 64')).toBeInTheDocument()
  })
})
