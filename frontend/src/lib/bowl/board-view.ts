// Bowl Buster board: the pure view logic behind the leaderboard (which columns, what a chip says,
// the what-if lines, search, wording, poll rate). No I/O; safe in the browser. Points come from
// scoring.ts and are never re-derived here.
import type { Board, BoardGame } from './board'
import { placeholderSlotLabel } from './bracket'
import { fmtClock, fmtShortDay } from '@/lib/display-time'
import { eliminatedTeams, scorePick, standings, type Hypo, type Outcome, type PickTone, type ScoreEntry, type Standing } from './scoring'
import { gamesInPlay, LIVE_WINDOW_AFTER_MS } from './sync'

const MINUS = '−'

/** 7 -> '+7', -3 -> '−3' (U+2212), 0 -> '0'. */
export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `${MINUS}${-n}` : '0')

/** -3 -> '−3', 7 -> '7'. */
export const plain = (n: number): string => (n < 0 ? `${MINUS}${-n}` : String(n))

export const ordinal = (n: number): string => {
  const lastTwo = n % 100
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`
  const suffix = ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'
  return `${n}${suffix}`
}

export function liveGames(games: BoardGame[]): BoardGame[] {
  return games.filter(g => g.status === 'in_progress' && !g.voided)
}

/** Scheduled games with both teams. One that kicked off over LIVE_WINDOW_AFTER_MS ago never played, so it is not next. */
export function nextGames(games: BoardGame[], n: number, now: Date): BoardGame[] {
  const cutoff = now.getTime() - LIVE_WINDOW_AFTER_MS
  return games
    .filter(g => g.status === 'scheduled' && !g.voided && !!g.home && !!g.away)
    .filter(g => !g.kickoffAt || Date.parse(g.kickoffAt) >= cutoff)
    .slice(0, Math.max(0, n))
}

export function gameCounts(games: BoardGame[]): { final: number; live: number; total: number } {
  const counted = games.filter(g => !g.voided)
  return {
    final: counted.filter(g => g.status === 'final').length,
    live: counted.filter(g => g.status === 'in_progress').length,
    total: counted.length,
  }
}

export interface BoardColumn {
  game: BoardGame
  /** Shown only from 561px. */
  wide: boolean
}

/** Focused game alone; else every live game plus the next game as a wide column; else (nothing live) the next game. */
export function boardColumns(games: BoardGame[], focusId: string | null, now: Date): BoardColumn[] {
  const focused = focusId ? games.find(g => g.id === focusId) : undefined
  if (focused) return [{ game: focused, wide: false }]
  const live = liveGames(games)
  const [next] = nextGames(games, 1, now)
  if (live.length === 0) return next ? [{ game: next, wide: false }] : []
  const cols: BoardColumn[] = live.map(game => ({ game, wide: false }))
  if (next) cols.push({ game: next, wide: true })
  return cols
}

/**
 * Whether a phone (under 561px) stacks the chips under the entry name instead of giving each game
 * a column: true when more than two columns are not `wide` (the wide one is hidden there anyway),
 * since a third chip column squeezes the name to a few letters on a 375px screen.
 */
export function stackChips(columns: BoardColumn[]): boolean {
  return columns.filter(c => !c.wide).length > 2
}

/** How many entries picked each side; a pick that is neither of the game's teams is not counted. */
export function pickSplit(game: BoardGame, entries: ScoreEntry[]): { home: number; away: number } {
  let home = 0
  let away = 0
  for (const e of entries) {
    const p = e.picks[game.id]
    if (!p) continue
    if (game.home && p === game.home.id) home += 1
    else if (game.away && p === game.away.id) away += 1
  }
  return { home, away }
}

export interface Chip {
  abbr: string
  tone: PickTone
  dead: boolean
  /** '+7' | '−3' | '0' | 'out' | 'void' | '' */
  text: string
}

export function chipFor(game: BoardGame, pick: string | undefined, teams: Board['teams'], eliminated: ReadonlySet<string>): Chip {
  const s = scorePick(game, pick, eliminated)
  if (!pick) return { abbr: '—', tone: s.tone, dead: s.dead, text: '' }
  const abbr = teams[pick]?.abbr ?? '?'
  const text = s.tone === 'void' ? 'void' : s.tone === 'out' ? 'out' : s.points === null ? '' : signed(s.points)
  return { abbr, tone: s.tone, dead: s.dead, text }
}

/** null when nothing is live. Otherwise places gained (up) or lost (down) against finals only. */
export function movement(s: Standing, anyLive: boolean): { dir: 'up' | 'down' | 'same'; places: number } | null {
  if (!anyLive) return null
  const delta = s.baseRank - s.rank
  if (delta > 0) return { dir: 'up', places: delta }
  if (delta < 0) return { dir: 'down', places: -delta }
  return { dir: 'same', places: 0 }
}

export type FocusLine =
  | { kind: 'dead'; entryId: string; entryName: string; pickAbbr: string }
  | { kind: 'none'; entryId: string; entryName: string }
  | {
      kind: 'pick'; entryId: string; entryName: string; rank: number; pickAbbr: string; otherAbbr: string
      /** Entries ranked above this one. */
      ahead: number
      /** Of those, the ones whose pick on this game is the other team (not a no-pick, not an eliminated team). */
      against: number
      ifPickBy10: number; ifOtherBy10: number
    }

/** For the first two of `mine` (in rank order): where the entry stands on this game. [] for a game with a team missing or already final. */
export function focusLines(board: Board, rows: Standing[], game: BoardGame, mine: string[]): FocusLine[] {
  const { home, away } = game
  if (!home || !away || game.status === 'final' || game.voided) return []
  const wanted = new Set(mine)
  const chosen = rows.filter(r => wanted.has(r.entryId)).slice(0, 2)
  const eliminated = eliminatedTeams(board.games)
  const abbrOf = (id: string) => board.teams[id]?.abbr ?? '?'
  const rankWith = (entryId: string, hypo: Hypo): number =>
    standings(board.games, board.entries, { [game.id]: hypo }).find(r => r.entryId === entryId)?.rank ?? 0

  const lines: FocusLine[] = []
  for (const row of chosen) {
    const entry = board.entries.find(e => e.id === row.entryId)
    if (!entry) continue
    const pick = entry.picks[game.id]
    const s = scorePick(game, pick, eliminated)
    if (s.dead) {
      lines.push({ kind: 'dead', entryId: entry.id, entryName: entry.name, pickAbbr: abbrOf(pick!) })
      continue
    }
    if (!pick || (pick !== home.id && pick !== away.id)) {
      lines.push({ kind: 'none', entryId: entry.id, entryName: entry.name })
      continue
    }
    const pickIsHome = pick === home.id
    const other = pickIsHome ? away.id : home.id
    const ahead = rows.filter(r => r.rank < row.rank)
    // "K have OTHER": only entries ahead that picked the other team. One with no pick, or with a
    // team that is out, does not have it.
    const against = ahead.filter(r => board.entries.find(e => e.id === r.entryId)?.picks[game.id] === other).length
    lines.push({
      kind: 'pick',
      entryId: entry.id,
      entryName: entry.name,
      rank: row.rank,
      pickAbbr: abbrOf(pick),
      otherAbbr: abbrOf(other),
      ahead: ahead.length,
      against,
      ifPickBy10: rankWith(entry.id, pickIsHome ? { home: 10, away: 0 } : { home: 0, away: 10 }),
      ifOtherBy10: rankWith(entry.id, pickIsHome ? { home: 0, away: 10 } : { home: 10, away: 0 }),
    })
  }
  return lines
}

/** Entry ids whose name contains q, ignoring case and outer spaces. Every id when q is blank. */
export function matchEntries(entries: ScoreEntry[], q: string): Set<string> {
  const needle = q.trim().toLowerCase()
  return new Set(entries.filter(e => needle === '' || e.name.toLowerCase().includes(needle)).map(e => e.id))
}

/** 'Void' | 'Final' | 'Q3 4:12' | 'Half' | 'Sat 2:30 PM' (in `timeZone`) | 'Time TBD' */
export function gameStatusText(game: BoardGame, timeZone: string): string {
  if (game.voided) return 'Void'
  if (game.status === 'final') return 'Final'
  if (game.status === 'in_progress') {
    const { period, clock } = game
    if (period === null) return clock ?? 'Live'
    if (period === 2 && clock !== null && clock.trim() === '0:00') return 'Half'
    const label = period >= 5 ? 'OT' : `Q${period}`
    return clock ? `${label} ${clock}` : label
  }
  if (game.kickoffTbd || !game.kickoffAt) return 'Time TBD'
  return `${fmtShortDay(game.kickoffAt, timeZone).split(',')[0]} ${fmtClock(game.kickoffAt, timeZone)}`
}

/** A bowl's name; a playoff row: its name, or its place in the bracket while unscheduled. */
export function gameTitle(game: BoardGame): string {
  if (game.round !== 'bowl' && game.slot && !game.kickoffAt) return placeholderSlotLabel(game.slot) ?? game.name
  return game.name
}

/** 30 seconds while a game is in play, else 5 minutes. */
export function pollDelayMs(games: BoardGame[], now: Date): number {
  const rows = games.map(g => ({ included: true, voided: g.voided, status: g.status, kickoff_at: g.kickoffAt }))
  return gamesInPlay(rows, now) ? 30_000 : 300_000
}

const joinNames = (names: string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/** The winner banner's two lines. `entries` are the board's entries. */
export function winnerLines(o: Outcome, entries: Array<Pick<ScoreEntry, 'id' | 'name' | 'tiebreaker'>>): { headline: string; detail: string | null } {
  const found = o.winnerIds.map(id => entries.find(e => e.id === id)).filter((e): e is NonNullable<typeof e> => !!e)
  const label = found.length === 1 ? 'Winner' : 'Winners'
  const headline = `${label}: ${joinNames(found.map(e => e.name))} · ${plain(o.points)} points`
  if (!o.tiebreak) return { headline, detail: null }
  const title = plain(o.tiebreak.title)
  const detail = found.length === 1
    ? `On the tiebreaker: guessed ${plain(found[0].tiebreaker)}, the game had ${title}.`
    : `On the tiebreaker: the game had ${title} points.`
  return { headline, detail }
}
