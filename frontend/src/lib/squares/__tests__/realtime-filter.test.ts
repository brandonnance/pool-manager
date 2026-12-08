import { describe, it, expect, vi } from 'vitest'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { MAX_REALTIME_IN_VALUES, gameIdsFilter, onPoolGameRows } from '../realtime-filter'

const ids = (n: number) => Array.from({ length: n }, (_, i) => `g${i + 1}`)

describe('gameIdsFilter', () => {
  it('builds sq_game_id=in.(...) for one game', () => {
    expect(gameIdsFilter(['g1'])).toBe('sq_game_id=in.(g1)')
  })

  it('builds it for several games, in order', () => {
    expect(gameIdsFilter(['a', 'b', 'c'])).toBe('sq_game_id=in.(a,b,c)')
  })

  it('builds it for exactly 100 games, the most Realtime accepts', () => {
    expect(MAX_REALTIME_IN_VALUES).toBe(100)
    expect(gameIdsFilter(ids(100))).toBe(`sq_game_id=in.(${ids(100).join(',')})`)
  })

  it('has no filter above 100 games (the caller falls back to the unfiltered channel)', () => {
    expect(gameIdsFilter(ids(101))).toBeNull()
  })

  it('has no filter for a pool with no games, never an empty in.()', () => {
    expect(gameIdsFilter([])).toBeNull()
  })
})

/** A channel that records each postgres_changes binding it is given. */
function recordingChannel() {
  const bindings: Array<Record<string, unknown>> = []
  const channel = {
    on: vi.fn((_type: string, config: Record<string, unknown>) => {
      bindings.push(config)
      return channel
    }),
  }
  return { channel: channel as unknown as RealtimeChannel, bindings }
}

describe('onPoolGameRows', () => {
  it('filters inserts and updates to the pool games on the server, and leaves deletes (ids only) unfiltered', () => {
    const { channel, bindings } = recordingChannel()
    onPoolGameRows(channel, 'sq_winners', ['g1', 'g2'], () => {})
    expect(bindings).toEqual([
      { event: 'INSERT', schema: 'public', table: 'sq_winners', filter: 'sq_game_id=in.(g1,g2)' },
      { event: 'UPDATE', schema: 'public', table: 'sq_winners', filter: 'sq_game_id=in.(g1,g2)' },
      { event: 'DELETE', schema: 'public', table: 'sq_winners' },
    ])
  })

  it('filters at 100 games', () => {
    const { channel, bindings } = recordingChannel()
    onPoolGameRows(channel, 'sq_score_changes', ids(100), () => {})
    expect(bindings.filter((b) => b.filter)).toHaveLength(2)
  })

  it('above 100 games listens to the whole table, as before, with no filter', () => {
    const { channel, bindings } = recordingChannel()
    onPoolGameRows(channel, 'sq_score_changes', ids(101), () => {})
    expect(bindings).toEqual([{ event: '*', schema: 'public', table: 'sq_score_changes' }])
  })

  it('with no games adds no listener', () => {
    const { channel, bindings } = recordingChannel()
    onPoolGameRows(channel, 'sq_winners', [], () => {})
    expect(bindings).toEqual([])
  })

  it('passes every event to the one handler', () => {
    const { channel } = recordingChannel()
    const handler = vi.fn()
    onPoolGameRows(channel, 'sq_winners', ['g1'], handler)
    const on = vi.mocked(channel.on as unknown as (t: string, c: unknown, h: unknown) => unknown)
    for (const call of on.mock.calls) expect(call[2]).toBe(handler)
  })
})
