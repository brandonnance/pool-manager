import { createAdminClient } from '@/lib/supabase/admin'
import { countedScoreGames, scoreGameOf, type BowlGameRow, type BowlPoolRow } from '@/lib/bowl/sync'
import { loadBoard, type Board } from '@/lib/bowl/board'
import { entryState } from '@/lib/bowl/entry-rules'
import { gameDone, gameResult, outcome, poolOver, standings } from '@/lib/bowl/scoring'
import { winnerLines } from '@/lib/bowl/board-view'
import { placeholderSlotLabel, type Slot } from '@/lib/bowl/bracket'
import { noticeTargets, owedPicks, reopenedGameIds } from '@/lib/bowl/repick'

/** Rows a request for picks returns at most. */
const PICK_PAGE = 1000

/**
 * Bowl Buster commissioner dashboard data. Uses the service-role client, so call it
 * ONLY after the page has established the viewer is a commissioner.
 */
export interface BowlDashboardData {
  bowlPool: BowlPoolRow
  poolStatus: string // pools.status
  games: BowlGameRow[] // ordered by kickoff_at, nulls last
  entryCount: number
  entrants: Array<{
    id: string; name: string; email: string; active: boolean; entryCount: number
    entries: Array<{ id: string; entryName: string; verified: boolean }> // oldest first; verified is the commissioner's own mark
    confirmation_sent_at: string | null; confirmation_error: string | null; created_at: string
    owes: number // picks this person's entries still owe on reopened games (disabled people included)
    repick_notice_sent_at: string | null; repick_notice_error: string | null
  }>
  /** people: active people who owe at least one pick; entries: distinct entries owing among them; notEmailed: who 'new' would email; skipped: owe but their confirmation never went out. */
  owed: { people: number; entries: number; notEmailed: number; skipped: number }
  /**
   * over: every counted game is voided or final with a result (`poolOver`). headline/detail: the winner lines once over; null
   * with no entries or when the board could not be read. open: the counted games not done (`gameDone`), named, only once the
   * championship is voided or final and the pool is not over (why there is no Finish button); else [].
   */
  finish: { over: boolean; headline: string | null; detail: string | null; open: string[] }
  /** The first five places. Empty before the lock and until a game has a score; null when the board could not be read. */
  top: Array<{ id: string; name: string; place: string; total: number }> | null
}

/** How many of the standings the Overview tab shows. */
const TOP = 5

function topOf(board: Board): BowlDashboardData['top'] {
  if (!board.games.some(g => gameResult(g))) return []
  const names = new Map(board.entries.map(e => [e.id, e.name]))
  const rows = standings(board.games, board.entries)
  return rows.slice(0, TOP).map(r => ({
    id: r.entryId, name: names.get(r.entryId) ?? '', total: r.total,
    place: `${rows.filter(o => o.rank === r.rank).length > 1 ? 'T' : ''}${r.rank}`,
  }))
}

/** How the settings card names a game still open: a playoff row ESPN has not filled (no kickoff) by its place in the bracket. */
function openGameName(g: BowlGameRow): string {
  if (g.round !== 'bowl' && g.bracket_slot && !g.kickoff_at) return placeholderSlotLabel(g.bracket_slot as Slot) ?? g.name
  return g.name
}

/** The counted games not done, once the championship row is voided or final but the pool is not over; else []. */
function openGames(games: BowlGameRow[], over: boolean): string[] {
  const title = games.find(g => g.round === 'final')
  if (over || !title || !(title.voided || title.status === 'final')) return []
  return games.filter(g => g.included && !gameDone(scoreGameOf(g))).map(openGameName)
}

function fail(what: string, error: { message?: string }): never {
  throw new Error(`Bowl Buster ${what}: ${error.message ?? 'database error'}`)
}

/**
 * A pool's games, people and entries, and who owes a pick. No board, no pick that is still hidden,
 * and no ESPN call, so the home page can read every pool with it.
 */
export async function readBowlPool(admin: ReturnType<typeof createAdminClient>, bowlPoolId: string):
  Promise<Pick<BowlDashboardData, 'games' | 'entryCount' | 'entrants' | 'owed'>> {
  const [gamesRes, entrantsRes, entriesRes] = await Promise.all([
    admin.from('bowl_games').select('*').eq('bowl_pool_id', bowlPoolId).order('kickoff_at', { ascending: true, nullsFirst: false }),
    admin.from('bowl_entrants')
      .select('id, name, email, active, confirmation_sent_at, confirmation_error, repick_notice_sent_at, repick_notice_error, created_at')
      .eq('bowl_pool_id', bowlPoolId)
      .order('created_at'),
    admin.from('bowl_entries').select('id, entrant_id, entry_name, submitted_at, verified').eq('bowl_pool_id', bowlPoolId).order('submitted_at'),
  ])
  if (gamesRes.error) fail('games', gamesRes.error)
  if (entrantsRes.error) fail('entrants', entrantsRes.error)
  if (entriesRes.error) fail('entries', entriesRes.error)

  const perEntrant = new Map<string, BowlDashboardData['entrants'][number]['entries']>()
  const oldestFirst = [...(entriesRes.data ?? [])].sort((a, b) => (a.submitted_at < b.submitted_at ? -1 : a.submitted_at > b.submitted_at ? 1 : 0))
  for (const e of oldestFirst) {
    const list = perEntrant.get(e.entrant_id) ?? []
    list.push({ id: e.id, entryName: e.entry_name, verified: e.verified })
    perEntrant.set(e.entrant_id, list)
  }

  const games = gamesRes.data ?? []
  const entries = entriesRes.data ?? []
  const entrants = entrantsRes.data ?? []

  // Only the picks of reopened games matter here; never read every pick.
  const reopened = reopenedGameIds(games)
  const picks: Array<{ entry_id: string; game_id: string; team_id: string }> = []
  if (reopened.length > 0) {
    for (let from = 0; ; from += PICK_PAGE) {
      const { data, error } = await admin
        .from('bowl_picks')
        .select('entry_id, game_id, team_id')
        .in('game_id', reopened)
        .order('entry_id')
        .order('game_id')
        .range(from, from + PICK_PAGE - 1)
      if (error) fail('picks', error)
      picks.push(...(data ?? []))
      if ((data?.length ?? 0) < PICK_PAGE) break
    }
  }
  const owed = owedPicks({ games, entries, picks })
  const owesBy = new Map<string, number>()
  for (const o of owed) owesBy.set(o.entrantId, (owesBy.get(o.entrantId) ?? 0) + 1)
  const noticeInput = entrants.map(e => ({ id: e.id, active: e.active, confirmation_sent_at: e.confirmation_sent_at, repick_notice_sent_at: e.repick_notice_sent_at ?? null }))
  const targets = noticeTargets({ owed, entrants: noticeInput, mode: 'new' })
  const activeIds = new Set(entrants.filter(e => e.active).map(e => e.id))
  const owingActive = owed.filter(o => activeIds.has(o.entrantId))

  return {
    games,
    entryCount: entries.length,
    entrants: entrants.map(e => {
      const own = perEntrant.get(e.id) ?? []
      return {
        ...e, entryCount: own.length, entries: own,
        owes: owesBy.get(e.id) ?? 0,
        repick_notice_sent_at: e.repick_notice_sent_at ?? null, repick_notice_error: e.repick_notice_error ?? null,
      }
    }),
    owed: {
      people: new Set(owingActive.map(o => o.entrantId)).size,
      entries: new Set(owingActive.map(o => o.entryId)).size,
      notEmailed: targets.send.length,
      skipped: targets.skipped.length,
    },
  }
}

export async function getBowlData(poolId: string): Promise<BowlDashboardData | null> {
  const admin = createAdminClient()
  const { data: bowlPool, error: poolErr } = await admin.from('bowl_pools').select('*').eq('pool_id', poolId).maybeSingle()
  if (poolErr) fail('pool', poolErr)
  if (!bowlPool) return null

  const poolRes = await admin.from('pools').select('status').eq('id', poolId).single()
  if (poolRes.error) fail('pool status', poolRes.error)

  // Read before the games: a board read while a game is in play brings in ESPN's scores first, so
  // the standings and the game counts below agree.
  let board: Board | null = null
  let boardFailed = false
  if (entryState(bowlPool, poolRes.data.status, new Date()) === 'locked') {
    try {
      const load = await loadBoard(admin, bowlPool.public_slug)
      if (load?.state === 'locked') board = load.board
    } catch {
      boardFailed = true
      console.error('[bowl/data] the board could not be read')
    }
  }

  const read = await readBowlPool(admin, bowlPool.id)
  const { games } = read

  const over = poolOver(countedScoreGames(games))
  const won = over && board ? outcome(board.games, board.entries) : null
  const { headline, detail } = won ? winnerLines(won, board!.entries) : { headline: null, detail: null }

  return {
    bowlPool,
    poolStatus: poolRes.data.status,
    ...read,
    finish: { over, headline, detail, open: openGames(games, over) },
    top: boardFailed ? null : board ? topOf(board) : [],
  }
}
