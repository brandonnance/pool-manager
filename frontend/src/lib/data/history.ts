/**
 * Reads the change history (`audit_log`) for the super admin's two screens: `Latest changes` on the
 * home page and `/admin/history`. The words are in `lib/history/lines.ts`.
 *
 * Service-role only: the database gives nobody else a right to the table. Call these ONLY after
 * checking that the viewer is a super admin.
 */
import { createAdminClient } from '@/lib/supabase/admin'
import { historyLines, type HistoryLine, type HistoryRow } from '@/lib/history/lines'

type Admin = ReturnType<typeof createAdminClient>

const PAGE_ROWS = 100
const LATEST = 8
const COLUMNS = 'id, created_at, actor_user_id, actor_name, action, entity_table, org_id, org_name, pool_id, pool_name, before, after, row_count'

export interface HistoryFilter { poolId?: string; personId?: string; /** From 1 */ page?: number }
interface Choice { id: string; name: string }
export interface History { lines: HistoryLine[]; pools: Choice[]; people: Choice[]; page: number; more: boolean }
/** A line for the home page, which shows no email address: the values under it stay here. */
export type LatestChange = Omit<HistoryLine, 'details'>

function must<T>(what: string, { data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error || !data) throw new Error(`The change history could not be read: ${error?.message ?? what}`)
  return data
}

/** One row more than a page, to know whether there is another. */
async function readRows(admin: Admin, { poolId, personId, page = 1 }: HistoryFilter): Promise<{ rows: HistoryRow[]; more: boolean }> {
  let query = admin.from('audit_log').select(COLUMNS)
  if (poolId) query = query.eq('pool_id', poolId)
  if (personId) query = query.eq('actor_user_id', personId)
  const from = (page - 1) * PAGE_ROWS
  // The id settles rows of one save, which share their moment, so a page break never repeats or drops one
  const rows = must('rows', await query.order('created_at', { ascending: false }).order('id').range(from, from + PAGE_ROWS))
  return { rows: rows.slice(0, PAGE_ROWS) as unknown as HistoryRow[], more: rows.length > PAGE_ROWS }
}

/** A deleted pool keeps its name in the line, with no link to nowhere. */
const linked = (lines: HistoryLine[], pools: ReadonlySet<string>) =>
  lines.map((l) => ({ ...l, poolId: l.poolId && pools.has(l.poolId) ? l.poolId : null }))

export async function getHistory(filter: HistoryFilter): Promise<History> {
  const admin = createAdminClient()
  const [{ rows, more }, poolsRes, peopleRes] = await Promise.all([
    readRows(admin, filter),
    admin.from('pools').select('id, name'),
    admin.from('profiles').select('id, display_name, email'),
  ])
  const pools = new Map(must('pools', poolsRes).map((p) => [p.id, p.name]))
  const current = new Set(pools.keys())
  for (const r of rows) if (r.pool_id && !pools.has(r.pool_id)) pools.set(r.pool_id, `${r.pool_name ?? 'A pool'} (deleted)`)
  const byName = (a: Choice, b: Choice) => a.name.localeCompare(b.name)
  return {
    lines: linked(historyLines(rows), current), more, page: filter.page ?? 1,
    pools: [...pools].map(([id, name]) => ({ id, name })).sort(byName),
    people: must('people', peopleRes).map((p) => ({ id: p.id, name: p.display_name || p.email?.split('@')[0] || 'No name' })).sort(byName),
  }
}

export async function latestChanges(admin: Admin, pools: ReadonlySet<string>): Promise<LatestChange[]> {
  const { rows } = await readRows(admin, {})
  return linked(historyLines(rows), pools).slice(0, LATEST)
    .map(({ id, at, who, whoId, text, place, poolId }) => ({ id, at, who, whoId, text, place, poolId }))
}
