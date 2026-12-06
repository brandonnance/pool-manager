import { beforeEach, describe, expect, it, vi } from 'vitest'

const after = vi.fn()
const lazySyncBowlPool = vi.fn(async () => true)
const admin = { admin: true }
vi.mock('next/server', () => ({ after: (fn: () => unknown) => after(fn) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => admin }))
vi.mock('../server', () => ({ lazySyncBowlPool: (...args: unknown[]) => lazySyncBowlPool(...(args as [])) }))

import { refreshBowlPoolInBackground } from '../background-sync'
import { BACKGROUND_SYNC_STALE_MS } from '../sync'

const NOW = new Date('2026-12-10T18:00:00Z')
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()

describe('refreshBowlPoolInBackground', () => {
  beforeEach(() => { after.mockClear(); lazySyncBowlPool.mockClear() })

  it('queues one sync for after the response when the last one is stale', async () => {
    expect(refreshBowlPoolInBackground({ id: 'bp1', last_synced_at: ago(BACKGROUND_SYNC_STALE_MS + 1) }, NOW)).toBe(true)
    expect(after).toHaveBeenCalledTimes(1)
    expect(lazySyncBowlPool).not.toHaveBeenCalled() // nothing runs while the page renders
    await after.mock.calls[0][0]()
    expect(lazySyncBowlPool).toHaveBeenCalledWith(admin, 'bp1')
  })

  it('does nothing while the last sync is recent', () => {
    expect(refreshBowlPoolInBackground({ id: 'bp1', last_synced_at: ago(BACKGROUND_SYNC_STALE_MS - 1000) }, NOW)).toBe(false)
    expect(after).not.toHaveBeenCalled()
  })

  it("does nothing for a pool never synced: the first sync is the commissioner's", () => {
    expect(refreshBowlPoolInBackground({ id: 'bp1', last_synced_at: null }, NOW)).toBe(false)
    expect(after).not.toHaveBeenCalled()
  })
})
