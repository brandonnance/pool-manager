import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { memoryAdmin, ndEntry, ndScore, ndWeek, tokenOf, POOLS } from '@/lib/desperation/__tests__/memory-admin'
import { getDesperationData } from '../desperation'

let admin: ReturnType<typeof memoryAdmin>
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => admin.admin }))

const OTHER = { nd_entries: [ndEntry(9, { id: 'x1', nd_pool_id: 'other-pool' })] }
const tables = () => ({
  ...POOLS,
  nd_weeks: [ndWeek(7)],
  nd_games: [],
  nd_entries: [ndEntry(1), ndEntry(2), ndEntry(3), ...OTHER.nd_entries],
  nd_week_scores: [ndScore('e001', 6, 10), ndScore('e002', 6, 3)],
})

/** The signed-in person's own database login: it can read the pool and schedule, and no player, pick or score. */
function session(): SupabaseClient<Database> {
  const db = memoryAdmin(tables())
  for (const table of ['nd_entries', 'nd_picks', 'nd_week_scores']) db.fail({ table, op: 'select' })
  return db.admin
}

const PLAYING_COMMISSIONER = { email: 'Player2@Example.com', isCommissioner: true, isSuperAdmin: false }

beforeEach(() => { admin = memoryAdmin(tables()) })

describe('getDesperationData', () => {
  it('gives a commissioner who plays their own link and nobody else\'s', async () => {
    const data = await getDesperationData(session(), 'p1', PLAYING_COMMISSIONER)

    expect(data.ndEntries.map((e) => e.id)).toEqual(['e001', 'e002', 'e003'])
    expect(data.ndEntries.map((e) => e.url?.endsWith(`/desperation/desperation/e/${tokenOf(2)}`) ?? null)).toEqual([null, true, null])
    const sent = JSON.stringify(data)
    expect(sent).not.toContain(tokenOf(1))
    expect(sent).not.toContain(tokenOf(3))
    expect(sent).not.toContain('access_token')
  })

  it('gives a commissioner who does not play no link at all', async () => {
    const data = await getDesperationData(session(), 'p1', { email: null, isCommissioner: true, isSuperAdmin: false })
    expect(data.ndEntries.map((e) => e.url)).toEqual([null, null, null])
  })

  it('gives the site admin every link in this pool', async () => {
    const data = await getDesperationData(session(), 'p1', { email: 'admin@example.com', isCommissioner: true, isSuperAdmin: true })
    expect(data.ndEntries.map((e) => e.url?.slice(-48))).toEqual([tokenOf(1), tokenOf(2), tokenOf(3)])
  })

  it('still totals the season for the standings', async () => {
    const data = await getDesperationData(session(), 'p1', PLAYING_COMMISSIONER)
    expect(data.ndSeasonTotals).toEqual({ e001: 10, e002: 3 })
  })

  it('shows a plain member the pool and schedule, with no players and no scores', async () => {
    const data = await getDesperationData(session(), 'p1', { email: 'player1@example.com', isCommissioner: false, isSuperAdmin: false })
    expect(data.ndPoolData?.id).toBe('nd1')
    expect(data.ndWeeks).toHaveLength(1)
    expect(data.ndEntries).toEqual([])
    expect(data.ndSeasonTotals).toEqual({})
  })

  it('throws when the players cannot be read, so the page shows its error screen', async () => {
    admin.fail({ table: 'nd_entries', op: 'select' })
    await expect(getDesperationData(session(), 'p1', PLAYING_COMMISSIONER)).rejects.toThrow()
  })
})
