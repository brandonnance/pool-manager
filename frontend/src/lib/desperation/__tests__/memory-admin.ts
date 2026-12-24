/**
 * An in-memory stand-in for the Supabase client, plus a small NFL Desperation season to fill it.
 * Filters, ordering, paging and the API's 1,000-row cap are applied for real, and any read or
 * write can be made to fail, so a query that forgets one of them shows.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { GameStatus, Selection, WeekStatus, Winner } from '../types'

export type Row = Record<string, unknown>
type Op = 'select' | 'insert' | 'update' | 'upsert' | 'delete'
type Fault = { table: string; op: Op; /** Let this many through first */ after?: number; /** Then fail this many (default: every one) */ times?: number }

/** Like the API: at most 1,000 rows per request, however many match. */
const MAX_ROWS = 1000

const compare = (a: unknown, b: unknown) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)

export function memoryAdmin(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = Object.fromEntries(
    Object.entries(seed).map(([t, rows]) => [t, rows.map((r) => ({ ...r }))])
  )
  const faults: Array<{ table: string; op: Op; after: number; times: number }> = []

  const failing = (table: string, op: Op) => {
    const fault = faults.find((f) => f.table === table && f.op === op && f.times > 0)
    if (!fault) return false
    if (fault.after > 0) {
      fault.after--
      return false
    }
    fault.times--
    return true
  }

  const admin = {
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = []
      const orders: Array<{ column: string; ascending: boolean }> = []
      let op: Op = 'select'
      let columns = '*'
      let counted = false
      let returning = false
      let values: Row = {}
      let incoming: Row[] = []
      let conflict: string[] = []
      let window: [number, number] = [0, MAX_ROWS - 1]

      const matching = () => (tables[table] ??= []).filter((r) => filters.every((f) => f(r)))
      const run = (): { data: Row[] | null; error: { message: string } | null; count?: number | null } => {
        if (failing(table, op)) return { data: null, error: { message: `${table} ${op} failed` } }
        if (op === 'update') {
          const changed = matching()
          for (const r of changed) Object.assign(r, values)
          return { data: returning ? changed.map((r) => ({ ...r })) : null, error: null }
        }
        if (op === 'delete') {
          const gone = new Set(matching())
          tables[table] = tables[table].filter((r) => !gone.has(r))
          return { data: null, error: null }
        }
        if (op === 'insert') {
          const added = incoming.map((r, i) => ({ id: `new${(tables[table] ??= []).length + i}`, ...r }))
          tables[table].push(...added)
          return { data: added, error: null }
        }
        if (op === 'upsert') {
          const rows = (tables[table] ??= [])
          for (const next of incoming) {
            const current = rows.find((r) => conflict.every((c) => r[c] === next[c]))
            if (current) Object.assign(current, next)
            else rows.push({ ...next })
          }
          return { data: null, error: null }
        }
        const sorted = [...matching()].sort((a, b) => {
          for (const { column, ascending } of orders) {
            const c = compare(a[column], b[column])
            if (c !== 0) return ascending ? c : -c
          }
          return 0
        })
        const [from, to] = window
        const page = sorted.slice(from, Math.min(to, from + MAX_ROWS - 1) + 1)
        const picked = columns === '*' ? page.map((r) => ({ ...r })) : page.map((r) =>
          Object.fromEntries(columns.split(',').map((c) => c.trim()).map((c) => [c, r[c]])))
        return { data: picked, error: null, count: counted ? sorted.length : null }
      }

      const b = {
        select(cols = '*', opts?: { count?: 'exact' }) { columns = cols; counted = opts?.count === 'exact'; returning = op !== 'select'; return b },
        update(patch: Row) { op = 'update'; values = patch; return b },
        delete() { op = 'delete'; return b },
        insert(rows: Row | Row[]) { op = 'insert'; incoming = Array.isArray(rows) ? rows : [rows]; return b },
        upsert(rows: Row | Row[], opts: { onConflict: string }) {
          op = 'upsert'
          incoming = Array.isArray(rows) ? rows : [rows]
          conflict = opts.onConflict.split(',')
          return b
        },
        eq(column: string, value: unknown) { filters.push((r) => r[column] === value); return b },
        in(column: string, list: unknown[]) { filters.push((r) => list.includes(r[column])); return b },
        /** Only `not(column, 'is', null)` */
        not(column: string, _is: 'is', value: null) { filters.push((r) => (r[column] ?? null) !== value); return b },
        limit(n: number) { window = [0, n - 1]; return b },
        /** Only `<column>.is.null,<column>.lt.<time>`: a claim, or the "last seen" throttle */
        or(either: string) {
          const [, column, before] = /^(\w+)\.is\.null,\1\.lt\.(.+)$/.exec(either)!
          filters.push((r) => r[column] == null || Date.parse(String(r[column])) < Date.parse(before))
          return b
        },
        order(column: string, opts?: { ascending?: boolean }) { orders.push({ column, ascending: opts?.ascending !== false }); return b },
        range(from: number, to: number) { window = [from, to]; return b },
        async maybeSingle() {
          const { data, error } = run()
          return { data: data?.[0] ?? null, error }
        },
        async single() {
          const { data, error } = run()
          return { data: data?.[0] ?? null, error: error ?? (data?.length ? null : { message: 'no rows' }) }
        },
        then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
          return Promise.resolve(run()).then(resolve, reject)
        },
      }
      return b
    },
  }

  return {
    admin: admin as unknown as SupabaseClient<Database>,
    tables,
    /** Make reads or writes of one table fail from now on. */
    fail(fault: Fault) { faults.push({ after: 0, times: Infinity, ...fault }) },
    /** Everything works again. */
    heal() { faults.length = 0 },
  }
}

// ---------------------------------------------------------------------------
// A season
// ---------------------------------------------------------------------------

export const SEASON = 2026
export const pad = (n: number, width = 3) => String(n).padStart(width, '0')
export const tokenOf = (n: number) => n.toString(16).padStart(48, '0')

export function ndWeek(n: number, over: Row = {}): Row {
  return {
    id: `w${n}`, season_year: SEASON, week_number: n, status: 'open' as WeekStatus,
    lock_at: '2026-10-25T17:00:00.000Z', first_kickoff_at: '2026-10-23T00:15:00.000Z', last_kickoff_at: '2026-10-27T00:15:00.000Z',
    finalized_at: null, ...over,
  }
}

export function ndGame(id: string, week: number, over: Row & { status?: GameStatus; winner?: Winner | null } = {}): Row {
  const winner = over.winner ?? null
  return {
    id, season_year: SEASON, week_number: week, espn_game_id: `espn-${id}`,
    home_team: 'Home', home_abbr: 'HOM', home_logo: null, away_team: 'Away', away_abbr: 'AWY', away_logo: null,
    kickoff_at: '2026-10-25T17:00:00.000Z', venue: null, neutral_site: false,
    home_score: winner === 'home' ? 20 : winner === 'away' ? 10 : null, away_score: winner === 'away' ? 20 : winner === 'home' ? 10 : null,
    status: 'scheduled', period: null, clock: null, winner, qualifies: winner === 'home' || winner === 'away',
    last_synced_at: '2026-10-20T12:00:00.000Z', spread: null, over_under: null, odds_details: null, odds_provider: null, ...over,
  }
}

export function ndEntry(n: number, over: Row = {}): Row {
  return {
    id: `e${pad(n)}`, nd_pool_id: 'nd1', email: `player${n}@example.com`, display_name: `Player ${n}`, access_token: tokenOf(n),
    active: true, joined_week: 1, last_seen_at: null, invite_sent_at: null, created_at: `2026-09-01T00:${pad(Math.floor(n / 60), 2)}:${pad(n % 60, 2)}.000Z`, ...over,
  }
}

export const ndPick = (entry: string, game: string, selection: Selection): Row => ({ entry_id: entry, game_id: game, selection })

export function ndScore(entry: string, week: number, points: number, over: Row = {}): Row {
  return {
    entry_id: entry, season_year: SEASON, week_number: week, points, finalized: true,
    picks_made: 1, qualifying_picks: 1, correct_picks: points > 0 ? 1 : 0, is_perfect: points > 0, ...over,
  }
}

export const POOLS: Record<string, Row[]> = {
  nd_pools: [{ id: 'nd1', pool_id: 'p1', season_year: SEASON, public_slug: 'desperation', grand_prize_week: 17, playoff_week: 18 }],
  pools: [{ id: 'p1', name: 'Desperation', status: 'open', org_id: 'o1' }],
}

// ---------------------------------------------------------------------------
// ESPN
// ---------------------------------------------------------------------------

/** ESPN's scoreboard entry for a stored game, with whatever ESPN now says differently. */
export function espnEvent(game: Row, now: { date?: string; state?: string; home?: number | null; away?: number | null } = {}) {
  const date = now.date ?? String(game.kickoff_at)
  /** Null: ESPN sends no score at all */
  const score = (n: number | null | undefined) => (n === null ? undefined : String(n ?? 0))
  return {
    id: game.espn_game_id, date, name: 'Away at Home', shortName: 'AWY @ HOM',
    competitions: [{
      id: game.espn_game_id, date,
      competitors: [
        { homeAway: 'home', team: { id: '1', abbreviation: 'HOM', displayName: 'Home' }, score: score(now.home) },
        { homeAway: 'away', team: { id: '2', abbreviation: 'AWY', displayName: 'Away' }, score: score(now.away) },
      ],
      status: { clock: 0, displayClock: '0:00', period: 0, type: { id: '1', name: now.state ?? 'STATUS_SCHEDULED', state: 'pre', completed: false } },
    }],
  }
}

export const espnReply = (events: unknown[]) => new Response(JSON.stringify({ events }), { status: 200, headers: { 'Content-Type': 'application/json' } })
