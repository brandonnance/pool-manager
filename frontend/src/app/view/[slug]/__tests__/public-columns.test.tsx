import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * The public squares page and its link-preview image read sq_games, sq_winners and
 * sq_score_changes with the anon key. They must name their columns: once anon may
 * select only some columns of a table, PostgREST refuses `select('*')` outright.
 */

type Rows = Record<string, unknown>
const selects: Record<string, string[]> = {}
let tableData: Record<string, Rows | Rows[]> = {}

function fakeClient() {
  return {
    from(table: string) {
      const result = () => {
        const data = tableData[table] ?? []
        return { data, error: null }
      }
      const one = () => {
        const data = tableData[table]
        return Promise.resolve({ data: Array.isArray(data) ? data[0] ?? null : data ?? null, error: null })
      }
      const query: Record<string, unknown> = {}
      Object.assign(query, {
        select: (columns: string) => {
          ;(selects[table] ??= []).push(columns)
          return query
        },
        eq: () => query,
        in: () => query,
        order: () => query,
        single: one,
        maybeSingle: one,
        then: (resolve: (v: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
      })
      return query
    },
  }
}

vi.mock('@supabase/supabase-js', () => ({ createClient: () => fakeClient() }))
vi.mock('@/lib/supabase/anon', () => ({ createAnonClient: () => fakeClient() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => ({})) }))
vi.mock('@/lib/squares/refresh-scores', () => ({ refreshBowlSeasonScoresSafely: vi.fn(async () => undefined) }))
const sizes: Record<string, unknown> = {}
vi.mock('@/components/squares/public-realtime-grid', () => ({ PublicRealtimeGrid: (p: Rows) => { sizes.grid = p.gridSize; return null } }))
vi.mock('@/components/squares/public-realtime-games', () => ({ PublicRealtimeGames: (p: Rows) => { sizes.games = p.gridSize; return null } }))
vi.mock('@/lib/og/share-card', () => ({ BRAND_CARD: {}, renderShareCard: vi.fn(async () => null) }))

import { renderToStaticMarkup } from 'react-dom/server'
import PublicViewPage from '../page'
import Image from '../opengraph-image'
import { renderShareCard } from '@/lib/og/share-card'

/** The column names in a select string, in order ("id,\n  name" -> ["id", "name"]). */
function columns(select: string): string[] {
  return select
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean)
}

const params = Promise.resolve({ slug: 'office' })

beforeEach(() => {
  for (const key of Object.keys(selects)) delete selects[key]
  tableData = {
    sq_pools: {
      id: 'sp',
      pool_id: 'p',
      public_slug: 'office',
      numbers_locked: true,
      row_numbers: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      col_numbers: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      mode: 'full_playoff',
      scoring_mode: 'score_change',
      win_moments: ['q1', 'halftime', 'q3', 'final'],
      reverse_scoring: false,
      event_type: 'custom',
      grid_size: 10,
    },
    pools: { id: 'p', name: 'Office squares', status: 'completed' },
    sq_squares: [],
    sq_games: [{ id: 'g1', round: 'cfp_r1', included: true, home_team: 'A', away_team: 'B' }],
    sq_winners: [],
    sq_score_changes: [],
  }
})

describe('the public squares page names the columns it reads', () => {
  it('reads sq_games, sq_winners and sq_score_changes without select("*")', async () => {
    await PublicViewPage({ params })

    for (const table of ['sq_games', 'sq_winners', 'sq_score_changes']) {
      expect(selects[table], `${table} was read`).toHaveLength(1)
      expect(selects[table][0], table).not.toContain('*')
    }
  })

  it('asks for exactly the columns the page and its live components use', async () => {
    await PublicViewPage({ params })

    expect(columns(selects.sq_pools[0])).toEqual(expect.arrayContaining(['scoring_mode', 'win_moments', 'grid_size']))
    expect(columns(selects.sq_games[0])).toEqual([
      'id', 'game_name', 'home_team', 'away_team',
      'home_score', 'away_score',
      'halftime_home_score', 'halftime_away_score',
      'q1_home_score', 'q1_away_score',
      'q3_home_score', 'q3_away_score',
      'status', 'round', 'current_period', 'current_clock',
      'pays_halftime', 'display_order', 'game_time', 'included',
    ])
    expect(columns(selects.sq_winners[0])).toEqual([
      'id', 'sq_game_id', 'square_id', 'win_type', 'payout', 'winner_name',
    ])
    expect(columns(selects.sq_score_changes[0])).toEqual([
      'id', 'sq_game_id', 'home_score', 'away_score', 'change_order', 'quarter_marker',
    ])
  })

  it.each([5, 10])('hands a %i-wide pool\'s own size to the grid and the games', async (size) => {
    ;(tableData.sq_pools as Rows).grid_size = size
    renderToStaticMarkup(await PublicViewPage({ params }))
    expect(sizes).toEqual({ grid: size, games: size })
  })

  it('reads only the anon-visible sq_squares columns', async () => {
    await PublicViewPage({ params })

    for (const column of columns(selects.sq_squares[0])) {
      expect(['id', 'sq_pool_id', 'row_index', 'col_index', 'participant_name']).toContain(column)
    }
  })
})

describe('the link-preview image names the columns it reads', () => {
  it('reads sq_games by round and included, not select("*")', async () => {
    await Image({ params })

    expect(selects.sq_games).toHaveLength(1)
    expect(columns(selects.sq_games[0])).toEqual(['round', 'included'])
  })

  it.each([[10, 'grid'], [5, 'grid5']])('a %i-wide pool shows its own grid in the picture', async (size, motif) => {
    ;(tableData.sq_pools as Rows).grid_size = size
    await Image({ params })
    expect(vi.mocked(renderShareCard)).toHaveBeenLastCalledWith(expect.objectContaining({ motif }))
  })
})
