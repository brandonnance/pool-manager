// The Bowl Buster board: the one reader that hands every entry's picks to a browser, and only
// once the pool is locked. Public, so it carries entry names and picks and nothing about a person.
import { SLOTS, type Slot, type TeamSnap } from './bracket'
import { entryState, type EntryState } from './entry-rules'
import { refreshBowlPoolInBackground } from './background-sync'
import { outcome, standings, type ScoreEntry, type ScoreGame } from './scoring'
import { errorMessage, getPublicPool, lazySyncBowlPool, type Admin } from './server'
import { asSeeds, asTeam, liveSyncDue, type BowlGameRow, type BowlPoolRow } from './sync'

export interface BoardGame extends ScoreGame {
  slot: Slot | null
  name: string
  home: TeamSnap | null
  away: TeamSnap | null
  kickoffAt: string | null
  kickoffTbd: boolean
  period: number | null
  clock: string | null
  voidReason: string | null
}

export interface Board {
  poolName: string
  slug: string
  seasonYear: number
  lockAt: string
  /** bowl_pools.last_synced_at */
  syncedAt: string | null
  /** Included rows only; by kickoff, then name; rows with no kickoff last, in SLOTS order. */
  games: BoardGame[]
  /** Every team on a game row, plus the 12 seeds. */
  teams: Record<string, { abbr: string; name: string }>
  /** By name; picks only for games in `games`. */
  entries: ScoreEntry[]
}

export interface BoardEntryRow {
  id: string
  entry_name: string
  tiebreaker: number
  picks: Array<{ game_id: string; team_id: string }>
}

const slotOf = (s: string | null): Slot | null => (s && (SLOTS as string[]).includes(s) ? (s as Slot) : null)
const slotRank = (g: BowlGameRow) => {
  const i = SLOTS.indexOf(g.bracket_slot as Slot)
  return i < 0 ? SLOTS.length : i
}

export function assembleBoard(args: { pool: BowlPoolRow; poolName: string; games: BowlGameRow[]; entries: BoardEntryRow[] }): Board {
  const { pool, poolName, entries } = args
  const included = args.games.filter(g => g.included)
  included.sort((a, b) => {
    if (a.kickoff_at && b.kickoff_at) {
      const d = Date.parse(a.kickoff_at) - Date.parse(b.kickoff_at)
      if (d !== 0) return d
      return a.name.localeCompare(b.name, 'en')
    }
    if (a.kickoff_at) return -1
    if (b.kickoff_at) return 1
    return slotRank(a) - slotRank(b) || a.name.localeCompare(b.name, 'en')
  })

  const teams: Board['teams'] = {}
  const note = (t: TeamSnap | null) => { if (t) teams[t.id] = { abbr: t.abbr, name: t.name } }
  for (const t of Object.values(asSeeds(pool.playoff_seeds))) note(t ?? null)

  const games: BoardGame[] = included.map(g => {
    const home = asTeam(g.home_team)
    const away = asTeam(g.away_team)
    note(home)
    note(away)
    return {
      id: g.id,
      round: g.round as BoardGame['round'],
      status: g.status as BoardGame['status'],
      voided: g.voided,
      home,
      away,
      homeScore: g.home_score,
      awayScore: g.away_score,
      slot: slotOf(g.bracket_slot),
      name: g.name,
      kickoffAt: g.kickoff_at,
      kickoffTbd: g.kickoff_tbd,
      period: g.period,
      clock: g.clock,
      voidReason: g.void_reason,
    }
  })

  const counted = new Set(games.map(g => g.id))
  // Built field by field: a person's name, email, token or entrant id can never ride along.
  const out: ScoreEntry[] = entries
    .map(e => ({
      id: e.id,
      name: e.entry_name,
      tiebreaker: e.tiebreaker,
      picks: Object.fromEntries(e.picks.filter(p => counted.has(p.game_id)).map(p => [p.game_id, p.team_id])),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en'))

  return {
    poolName,
    slug: pool.public_slug,
    seasonYear: pool.season_year,
    lockAt: pool.lock_at ?? '',
    syncedAt: pool.last_synced_at,
    games,
    teams,
    entries: out,
  }
}

/** `won`: the pool is over and this entry is a winner. */
export interface EntryStanding { rank: number; total: number; of: number; won: boolean }

/** The place and points of each asked-for entry, read from `standings`; an id not on the board is left out. */
export function entryStandings(board: Board, entryIds: string[]): Record<string, EntryStanding> {
  const wanted = new Set(entryIds)
  const rows = standings(board.games, board.entries)
  const winners = new Set(outcome(board.games, board.entries)?.winnerIds)
  const out: Record<string, EntryStanding> = {}
  for (const r of rows) if (wanted.has(r.entryId)) out[r.entryId] = { rank: r.rank, total: r.total, of: rows.length, won: winners.has(r.entryId) }
  return out
}

export type BoardLoad = { state: 'locked'; board: Board } | { state: 'not_locked'; entryState: EntryState }

/**
 * Entries read per request. The API's 1,000-row cap counts top-level rows (entries) only; each
 * entry's picks (about 46) come back embedded inside its row, so a page of 200 entries is 200 rows.
 */
const ENTRY_PAGE = 200

async function readGames(admin: Admin, bowlPoolId: string): Promise<BowlGameRow[]> {
  const { data, error } = await admin.from('bowl_games').select('*').eq('bowl_pool_id', bowlPoolId)
  if (error) throw new Error(errorMessage(error))
  return data ?? []
}

// Entries in pages of 200 (ENTRY_PAGE), each with its picks embedded: no separate picks read. The
// 1,000-row cap applies to the top-level rows; the embedded picks come back whole inside each
// entry row (observed: 116 entries carrying 5,336 picks arrived in one page). Ordered by id so no
// page skips or repeats a row. Every entry is read, including those of a person whose link was
// turned off.
async function readEntries(admin: Admin, bowlPoolId: string): Promise<BoardEntryRow[]> {
  const entries: BoardEntryRow[] = []
  for (let from = 0; ; from += ENTRY_PAGE) {
    const { data, error } = await admin
      .from('bowl_entries')
      .select('id, entry_name, tiebreaker, bowl_picks(game_id, team_id)')
      .eq('bowl_pool_id', bowlPoolId)
      .order('id')
      .range(from, from + ENTRY_PAGE - 1)
    if (error) throw new Error(errorMessage(error))
    for (const r of data ?? []) entries.push({ id: r.id, entry_name: r.entry_name, tiebreaker: r.tiebreaker, picks: r.bowl_picks })
    if ((data?.length ?? 0) < ENTRY_PAGE) break
  }
  return entries
}

/** How long a locked pool's entries (with their picks) are held in memory, per server instance. */
export const BOARD_ENTRIES_TTL_MS = 300_000

/**
 * A locked pool's entries with their picks, by bowl pool id, and when they were read. No player
 * can change an entry after the lock, so the 30-second poll need not read them again each time.
 * Read and written only in loadBoard, after its lock gate. One consequence: an entry the
 * commissioner removes after the lock can stay on the public board for up to 5 minutes.
 */
const heldEntries = new Map<string, { readAt: number; rows: BoardEntryRow[] }>()

/** Forgets every held pool. For tests. */
export function clearBoardEntriesCache(): void {
  heldEntries.clear()
}

/**
 * null for an unknown slug. Reads no entry and no pick unless the pool is locked. Once it is, the
 * pool row and the games are read on every call and the entries at most once per
 * BOARD_ENTRIES_TTL_MS per server instance.
 */
export async function loadBoard(admin: Admin, slug: string, now: Date = new Date()): Promise<BoardLoad | null> {
  const found = await getPublicPool(admin, slug)
  if (!found) return null
  const state = entryState(found.bowlPool, found.pool.status, now)
  if (state !== 'locked') return { state: 'not_locked', entryState: state }

  let bowlPool = found.bowlPool
  let games = await readGames(admin, bowlPool.id)

  // A finished pool is final: a page load never calls ESPN for it (the commissioner's Sync button still can).
  const finished = found.pool.status === 'completed'
  if (!finished && liveSyncDue(bowlPool, games, now)) {
    // A game is in play: refresh first so the board is live, but never let ESPN fail the page.
    try {
      if (await lazySyncBowlPool(admin, bowlPool.id, { claimTtlMs: 25_000 })) {
        const { data: fresh, error } = await admin.from('bowl_pools').select('*').eq('id', bowlPool.id).single()
        if (error) throw new Error(errorMessage(error))
        const freshGames = await readGames(admin, bowlPool.id)
        bowlPool = fresh
        games = freshGames
      }
    } catch (e) {
      console.error('[bowl/board] live sync failed:', errorMessage(e))
    }
  } else if (!finished) {
    refreshBowlPoolInBackground(bowlPool)
  }

  // Only here, past the lock gate (the not_locked return above), may a pool's entries be held or
  // served from memory: nothing read before the lock is ever kept. The pool row and the games are
  // read on every call above, so the scores stay live. A failed read throws and holds nothing.
  const held = heldEntries.get(bowlPool.id)
  const age = held ? now.getTime() - held.readAt : -1
  let entries: BoardEntryRow[]
  if (held && age >= 0 && age < BOARD_ENTRIES_TTL_MS) {
    entries = held.rows
  } else {
    entries = await readEntries(admin, bowlPool.id)
    heldEntries.set(bowlPool.id, { readAt: now.getTime(), rows: entries })
  }

  return { state: 'locked', board: assembleBoard({ pool: bowlPool, poolName: found.pool.name, games, entries }) }
}
