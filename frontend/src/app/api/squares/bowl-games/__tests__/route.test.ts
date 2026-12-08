import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { PostseasonGame } from '@/lib/squares/espn-postseason'

const POOL_ID = '11111111-1111-4111-8111-111111111111'

// What the fake database holds and what the route wrote to it
let existing: Array<Record<string, unknown>> = []
let inserted: Array<Record<string, unknown>> = []
let espnGames: PostseasonGame[] = []

vi.mock('@/lib/squares/server-auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/squares/server-auth')>()
  const supabase = {
    from: () => ({
      select: () => ({ eq: async () => ({ data: existing, error: null }) }),
      insert: async (rows: Array<Record<string, unknown>>) => {
        inserted.push(...rows)
        return { error: null }
      },
      update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
    }),
  }
  return {
    ...actual,
    requireSquaresCommissioner: vi.fn(async () => ({
      supabase,
      sqPool: { id: POOL_ID, event_type: 'custom' },
      pool: { status: 'open' },
    })),
  }
})

vi.mock('@/lib/squares/espn-postseason', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/squares/espn-postseason')>()
  return { ...actual, fetchPostseason: vi.fn(async () => espnGames) }
})

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))

import { POST } from '../route'

function espn(id: string, round: PostseasonGame['round'], game_time: string): PostseasonGame {
  return {
    espn_game_id: id,
    game_name: id,
    round,
    game_time,
    home_team: 'TBD',
    away_team: 'TBD',
    home_score: null,
    away_score: null,
    q1_home_score: null,
    q1_away_score: null,
    halftime_home_score: null,
    halftime_away_score: null,
    q3_home_score: null,
    q3_away_score: null,
    status: 'scheduled',
    canceled: false,
    period: 0,
    clock: '0:00',
  }
}

const SEASON = [
  espn('bowl', 'cfb_bowl', '2099-12-18T22:00:00.000Z'),
  espn('r1', 'cfp_r1', '2099-12-19T01:00:00.000Z'),
  espn('qf', 'cfp_qf', '2100-01-01T01:00:00.000Z'),
  espn('sf', 'cfp_sf', '2100-01-15T00:30:00.000Z'),
  espn('final', 'cfp_final', '2100-01-26T00:30:00.000Z'),
]

const post = (body: Record<string, unknown>) =>
  POST(
    new NextRequest('http://localhost:3000/api/squares/bowl-games', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  )

beforeEach(() => {
  existing = []
  inserted = []
  espnGames = SEASON
})

describe('POST /api/squares/bowl-games', () => {
  it('loads only the playoff when no choice is sent, with the championship on final plus halftime', async () => {
    const response = await post({ sqPoolId: POOL_ID })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true, added: 4, message: 'Added 4 games.' })
    expect(inserted.map((g) => [g.espn_game_id, g.pays_halftime, g.sq_pool_id])).toEqual([
      ['r1', false, POOL_ID],
      ['qf', false, POOL_ID],
      ['sf', false, POOL_ID],
      ['final', true, POOL_ID],
    ])
  })

  it('loads every bowl as well when asked, every game on final only', async () => {
    const response = await post({ sqPoolId: POOL_ID, scope: 'all' })
    expect(response.status).toBe(200)
    expect(inserted.map((g) => g.espn_game_id)).toEqual(['bowl', 'r1', 'qf', 'sf', 'final'])
    expect(inserted.every((g) => g.pays_halftime === false)).toBe(true)
  })

  it('refuses a choice it does not know', async () => {
    const response = await post({ sqPoolId: POOL_ID, scope: 'everything' })
    expect(response.status).toBe(400)
    expect(inserted).toEqual([])
  })

  it('says so when ESPN lists bowls but no playoff games yet', async () => {
    espnGames = [SEASON[0]]
    const response = await post({ sqPoolId: POOL_ID, scope: 'playoff' })
    expect(response.status).toBe(404)
    expect((await response.json()).error).toMatch(/playoff games/i)
    expect(inserted).toEqual([])
  })
})
