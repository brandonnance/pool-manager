'use client'

import { useEffect, useEffectEvent, useId, useMemo, useState, type JSX } from 'react'
import { Search } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import type { Board, BoardGame } from '@/lib/bowl/board'
import {
  boardColumns, chipFor, focusLines, gameCounts, gameStatusText, gameTitle, liveGames, matchEntries,
  movement, nextGames, pickSplit, plain, pollDelayMs, stackChips, winnerLines, type BoardColumn,
} from '@/lib/bowl/board-view'
import { useViewerZone } from '@/components/local-time'
import { fmtClockZone, fmtWeekdayClock } from '@/lib/display-time'
import { eliminatedTeams, outcome, standings } from '@/lib/bowl/scoring'
import { BoardTable, type ColumnView, type RowView, type SectionView } from './board-table'
import { FocusPanel, type FocusSideView, type FocusView } from './focus-panel'
import { FullSheet } from './full-sheet'
import { GameStrip, type GameCardView, type GameSideView } from './game-strip'
import { entriesText, groupRows } from './sections'
import { useBoard } from './use-board'
import { useMyEntries } from './use-my-entries'
import { WinnerBanner } from './winner-banner'

/** The views of the board, one tab each; a single view would show no tab bar. */
type TabId = 'board' | 'sheet'
const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'board', label: 'Leaderboard' },
  { id: 'sheet', label: 'The full sheet' },
]

/** A sync older than this while a game is in play earns the "last updated" line. */
const SYNC_LATE_MS = 2 * 60_000
/** pollDelayMs answers this while a game is in play (from 10 minutes before a kickoff to the final). */
const IN_PLAY_POLL_MS = 30_000

/** When the board on screen arrived: null on the server and the first render, so they match. */
function useArrivedAt(board: Board): number | null {
  const [at, setAt] = useState<number | null>(null)
  const mark = useEffectEvent(() => setAt(Date.now()))
  useEffect(() => {
    mark()
  }, [board])
  return at
}

function cardView(game: BoardGame, board: Board, timeZone: string): GameCardView {
  const split = pickSplit(game, board.entries)
  const both = split.home + split.away
  const side = (abbr: string | undefined, count: number, score: number | null): GameSideView => ({
    abbr: abbr ?? 'TBD',
    count,
    share: both === 0 ? 0 : Math.round((100 * count) / both),
    score: game.status === 'scheduled' ? null : score,
  })
  return {
    id: game.id,
    title: gameTitle(game),
    status: gameStatusText(game, timeZone),
    live: game.status === 'in_progress',
    upcoming: game.status === 'scheduled',
    sides: [side(game.away?.abbr, split.away, game.awayScore), side(game.home?.abbr, split.home, game.homeScore)],
  }
}

function columnView({ game, wide }: BoardColumn): ColumnView {
  return {
    id: game.id,
    title: gameTitle(game),
    wide,
    live: game.status === 'in_progress' && !game.voided,
    next: game.status === 'scheduled' && !game.voided,
    away: game.away?.abbr ?? 'TBD',
    home: game.home?.abbr ?? 'TBD',
  }
}

function focusView(game: BoardGame, board: Board, eliminated: ReadonlySet<string>, lines: FocusView['lines'], timeZone: string): FocusView {
  const split = pickSplit(game, board.entries)
  const side = (team: BoardGame['home'], count: number): FocusSideView => {
    // What a pick on this team scores as things stand: the chip's own text, from scoring.ts.
    const chip = team ? chipFor(game, team.id, board.teams, eliminated) : null
    return { abbr: team?.abbr ?? 'TBD', count, asItStands: chip && (chip.tone === 'win' || chip.tone === 'lose') ? chip.text : null }
  }
  const { home, away, homeScore, awayScore } = game
  const state: FocusView['state'] =
    game.status !== 'scheduled' && home && away && homeScore !== null && awayScore !== null
      ? { kind: 'score', away: away.name, awayScore, home: home.name, homeScore, status: gameStatusText(game, timeZone), live: game.status === 'in_progress' && !game.voided }
      : game.status === 'scheduled' && !game.voided
        ? { kind: 'kickoff', at: game.kickoffTbd || !game.kickoffAt ? null : fmtWeekdayClock(game.kickoffAt, timeZone) }
        : { kind: 'status', status: gameStatusText(game, timeZone) }
  return { title: gameTitle(game), state, sides: [side(away, split.away), side(home, split.home)], lines }
}

/** The public leaderboard once picks lock: refreshes itself, and works one-handed on a phone. */
export function BowlBoard({ initial }: { initial: Board }): JSX.Element {
  const { board, stale } = useBoard(initial.slug, initial)
  const arrivedAt = useArrivedAt(board)
  const timeZone = useViewerZone()
  const [tab, setTab] = useState<TabId>(TABS[0].id)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const searchId = useId()

  const known = useMemo(() => board.entries.map(e => e.id), [board.entries])
  const { mine, toggle } = useMyEntries(initial.slug, known)

  // Scoring runs once per board; everything below reads these rows.
  const { rows, eliminated, result } = useMemo(
    () => ({
      rows: standings(board.games, board.entries),
      eliminated: eliminatedTeams(board.games),
      // Null until every game that counts is final or voided; the banner follows the live board.
      result: outcome(board.games, board.entries),
    }),
    [board],
  )
  const final = result ? winnerLines(result, board.entries) : null

  // Null until the first effect, so the server render and the first client render agree (nothing is aged out yet).
  const now = useMemo(() => new Date(arrivedAt ?? 0), [arrivedAt])
  const live = useMemo(() => liveGames(board.games), [board])
  // The strip: every live game, then the next two to play. A focus holds only while its game is on
  // it, so it ends by itself when that game goes final (the strip may be gone by then).
  const stripGames = useMemo(() => [...live, ...nextGames(board.games, 2, now)], [board, live, now])
  const focused = useMemo(() => (focusId ? stripGames.find(g => g.id === focusId) ?? null : null), [stripGames, focusId])
  const cards = useMemo(() => stripGames.map(g => cardView(g, board, timeZone)), [board, stripGames, timeZone])
  const columns = useMemo(() => boardColumns(board.games, focused?.id ?? null, now), [board, focused, now])
  const columnViews = useMemo(() => columns.map(columnView), [columns])
  const stacked = stackChips(columns)

  const rowViews = useMemo((): RowView[] => {
    const byId = new Map(board.entries.map(e => [e.id, e]))
    const mineSet = new Set(mine)
    const anyLive = live.length > 0
    return rows.map(s => {
      const entry = byId.get(s.entryId)!
      const chips = columns.map(c => chipFor(c.game, entry.picks[c.game.id], board.teams, eliminated))
      return {
        entryId: s.entryId,
        name: entry.name,
        place: s.rank,
        move: movement(s, anyLive),
        chips,
        // The same chips, for the columns a phone shows; a game with no pick gets none, since a
        // bare dash with no column header above it would not say which game it was.
        phoneChips: stacked
          ? columns.flatMap((c, i) => (!c.wide && entry.picks[c.game.id] ? [{ id: c.game.id, title: columnViews[i].title, chip: chips[i] }] : []))
          : [],
        points: plain(s.total),
        mine: mineSet.has(s.entryId),
      }
    })
  }, [board, rows, eliminated, columns, columnViews, stacked, live, mine])

  const focus = useMemo(
    () => (focused ? focusView(focused, board, eliminated, focusLines(board, rows, focused, mine), timeZone) : null),
    [focused, board, eliminated, rows, mine, timeZone],
  )

  const searching = query.trim() !== ''
  const matched = useMemo(() => matchEntries(board.entries, query), [board, query])
  const sections: SectionView[] = groupRows(rowViews, { searching, matched, mine })
  const shown = sections.reduce((n, s) => n + s.rows.length, 0)

  const counts = gameCounts(board.games)
  const total = board.entries.length
  const syncedAt = board.syncedAt
  const syncLate =
    syncedAt !== null &&
    arrivedAt !== null &&
    arrivedAt - Date.parse(syncedAt) > SYNC_LATE_MS &&
    pollDelayMs(board.games, new Date(arrivedAt)) === IN_PLAY_POLL_MS

  // Tapping the focused card again, or `N live now`, goes back to every live game.
  const onFocus = (gameId: string | null) => setFocusId(current => (gameId !== null && gameId !== current ? gameId : null))

  return (
    <div className="space-y-3">
      <div className="text-ink-muted">
        <p>{`${entriesText(total)} · ${counts.final} of ${counts.total} games final · ${counts.live} live now`}</p>
        {syncedAt !== null && (stale || syncLate) && (
          <p className="mt-1 text-sm">{`Scores last updated ${fmtClockZone(syncedAt, timeZone)}.`}</p>
        )}
        {board.games.filter(g => g.voided).map(g => (
          <p key={g.id} className="mt-1 max-w-[70ch] break-words text-sm">
            {`${gameTitle(g)} was voided: it scores 0 for everyone.${g.voidReason ? ` Reason: ${g.voidReason}` : ''}`}
          </p>
        ))}
      </div>

      {final && <WinnerBanner headline={final.headline} detail={final.detail} />}

      {/* The full sheet runs edge to edge on a phone, as the mock does: it takes back the shell's 16px gutter. */}
      <section
        className={cn(
          'rounded-md border border-rule bg-paper shadow-sheet',
          tab === 'sheet' && 'max-[561px]:-mx-4 max-[561px]:rounded-none max-[561px]:border-x-0',
        )}
      >
        {total === 0 ? (
          <p className="p-4 text-ink-muted sm:p-6">No entries were in when picks locked.</p>
        ) : (
          <Tabs value={tab} onValueChange={v => setTab(v as TabId)}>
            {TABS.length > 1 && (
              <TabsList className="flex w-full justify-start px-2">
                {TABS.map(t => (
                  <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>
                ))}
              </TabsList>
            )}

            <div className="sticky top-0 z-10 flex items-center gap-2.5 border-b border-rule bg-paper px-4 py-2.5 first:rounded-t-md">
              <label htmlFor={searchId} className="sr-only">Find an entry by name</label>
              <div className="relative min-w-0 flex-1">
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
                <input
                  id={searchId}
                  type="search"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Find an entry by name"
                  autoComplete="off"
                  className="h-11 w-full rounded-md border border-field bg-paper pl-9 pr-3 text-base outline-none focus-visible:border-ledger focus-visible:ring-[3px] focus-visible:ring-ledger/25"
                />
              </div>
              <span role="status" className="whitespace-nowrap text-xs text-ink-muted">
                {searching ? `${matched.size} of ${total}` : ''}
              </span>
            </div>

            <TabsContent value="board" className="mt-0">
              {/* Nothing live and nothing left to play: no strip at all, not a lone "0 live now". */}
              {cards.length > 0 && <GameStrip liveCount={counts.live} cards={cards} focusId={focused?.id ?? null} onFocus={onFocus} />}
              {focus && <FocusPanel view={focus} />}
              {live.length > 0 && (
                <p className="px-4 pt-2.5 text-xs text-ink-muted">
                  Points count live games as if they ended right now. ▲▼ shows places gained or lost since those games kicked off.
                </p>
              )}
              {shown === 0 ? (
                <p className="px-4 py-6 text-sm text-ink-muted">No entry matches that name.</p>
              ) : (
                <div className="pt-2.5">
                  <BoardTable columns={columnViews} sections={sections} stacked={stacked} onToggle={toggle} />
                </div>
              )}
            </TabsContent>

            {/* data-shell-wide lifts the page's 64rem cap (PublicShell, width="fluid"), only while the sheet shows. */}
            <TabsContent value="sheet" className="mt-0" data-shell-wide={tab === 'sheet' ? '' : undefined}>
              <FullSheet board={board} rows={rows} eliminated={eliminated} mine={mine} onToggleMine={toggle} query={query} />
            </TabsContent>
          </Tabs>
        )}
      </section>
    </div>
  )
}
