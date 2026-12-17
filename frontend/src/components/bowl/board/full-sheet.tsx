'use client'

import { memo, useLayoutEffect, useMemo, useRef, type JSX } from 'react'
import { cn } from '@/lib/utils'
import type { Board } from '@/lib/bowl/board'
import { chipFor, matchEntries, ordinal, plain, type Chip } from '@/lib/bowl/board-view'
import { useViewerZone } from '@/components/local-time'
import { sheetHead, sheetStartGameId } from '@/lib/bowl/full-sheet-view'
import type { Standing } from '@/lib/bowl/scoring'
import { LiveDot } from './game-strip'
import { PICK_TONE, pickMarks } from './pick-chip'
import { groupRows } from './sections'

interface SheetRowView {
  entryId: string
  name: string
  place: number
  /** ordinal(place): '4th', for the slim column. */
  placeText: string
  /** plain(total) */
  points: string
  /** One per game, in board order. */
  cells: Array<{ gameId: string; chip: Chip }>
  tiebreaker: number
}

// Slim (112px) on a phone with place and points under the name; 220px with them beside it from 561px.
const ENTRY_WIDTH =
  'w-[112px] min-w-[112px] max-w-[112px] px-1.5 min-[561px]:w-[220px] min-[561px]:min-w-[220px] min-[561px]:max-w-[220px] min-[561px]:px-2.5'
const COLUMN_WIDTH = 'min-w-[46px] px-0.5 min-[561px]:min-w-[58px] min-[561px]:px-1'
// Sticky cells need an opaque fill or the cells scrolling under them show through.
const HEAD =
  'sticky top-0 z-20 border-b border-r border-b-rule-strong border-r-rule bg-paper-shade py-1.5 align-bottom font-normal text-ink-muted'
const CORNER = cn(HEAD, ENTRY_WIDTH, 'left-0 z-30 border-r-rule-strong text-left font-bold uppercase tracking-[0.04em]')
const GAME_HEAD = cn(HEAD, COLUMN_WIDTH, 'text-center')
const TIEBREAKER_HEAD = cn(HEAD, 'px-1.5 text-center font-bold uppercase tracking-[0.04em]')
const ENTRY_CELL = cn(
  'sticky left-0 z-10 border-b border-r border-b-rule border-r-rule-strong bg-paper py-0.5 text-left align-middle font-normal group-hover:bg-paper-shade',
  ENTRY_WIDTH,
)
const CELL = cn('whitespace-nowrap border-b border-r border-rule py-1 text-center align-middle [&>*]:block', COLUMN_WIDTH)
// Built once: about 5,000 cells re-render on each poll.
const CELL_BY_TONE = Object.fromEntries(
  (Object.keys(PICK_TONE) as Chip['tone'][]).map(tone => [tone, cn(CELL, PICK_TONE[tone])]),
) as Record<Chip['tone'], string>

// With a mouse or trackpad the box ends inside the window while the page is at its top, so its sideways
// scrollbar is always on screen (never under 24rem tall, or a short window would show only a few rows).
// On a touch screen people swipe, so it takes the window less the sticky search bar once the page is scrolled.
const BOX_HEIGHT = 'max-h-[calc(100dvh-80px)] pointer-fine:max-h-[max(24rem,calc(100dvh-var(--sheet-top,80px)-1rem))]'

const NOTE = 'Every entry, every pick. Scroll right for later games. Crossed-out playoff picks are teams already eliminated.'

/**
 * Every entry (rows, in rank order) against every game (columns, in board order), then the
 * tiebreaker, like the paper sheet the pool used to pass around. It scrolls inside its own box
 * with the header row and the entry column held in place. On first show it opens at the first
 * live game (or the next one to play); after that it never moves the reader, so a new board from
 * a poll leaves the scroll where it is. A tap on a row marks the entry as yours.
 */
export function FullSheet({
  board, rows, eliminated, mine, onToggleMine, query,
}: {
  board: Board
  rows: Standing[]
  eliminated: ReadonlySet<string>
  mine: string[]
  onToggleMine: (entryId: string) => void
  query: string
}): JSX.Element {
  const timeZone = useViewerZone()
  const heads = useMemo(() => board.games.map(g => sheetHead(g, timeZone)), [board.games, timeZone])
  const startId = useMemo(() => sheetStartGameId(board.games), [board.games])

  const rowViews = useMemo((): SheetRowView[] => {
    const byId = new Map(board.entries.map(e => [e.id, e]))
    return rows.map(s => {
      const entry = byId.get(s.entryId)!
      return {
        entryId: s.entryId,
        name: entry.name,
        place: s.rank,
        placeText: ordinal(s.rank),
        points: plain(s.total),
        cells: board.games.map(g => ({ gameId: g.id, chip: chipFor(g, entry.picks[g.id], board.teams, eliminated) })),
        tiebreaker: entry.tiebreaker,
      }
    })
  }, [board, rows, eliminated])

  const matched = useMemo(() => matchEntries(board.entries, query), [board.entries, query])
  const mineSet = useMemo(() => new Set(mine), [mine])
  const sections = groupRows(rowViews, { searching: query.trim() !== '', matched, mine })
  const shown = sections.reduce((n, s) => n + s.rows.length, 0)

  const boxRef = useRef<HTMLDivElement>(null)
  const cornerRef = useRef<HTMLTableCellElement>(null)
  const startRef = useRef<HTMLTableCellElement>(null)
  const opened = useRef(false)
  // Once, before the first paint: the start game's column goes right beside the entry column.
  useLayoutEffect(() => {
    if (opened.current) return
    opened.current = true
    const box = boxRef.current
    const corner = cornerRef.current
    const start = startRef.current
    if (box && corner && start) box.scrollLeft = Math.max(0, start.offsetLeft - corner.offsetWidth)
  }, [])

  // How far down the page the box starts: BOX_HEIGHT takes it off the window's height. Measured again
  // when the page changes size, since the header can wrap and a banner or a late-scores line can appear.
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    const measure = () => box.style.setProperty('--sheet-top', `${Math.round(box.getBoundingClientRect().top + window.scrollY)}px`)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(document.body)
    return () => observer.disconnect()
  }, [])

  return (
    <>
      <p className="px-4 py-2.5 text-xs text-ink-muted">{NOTE}</p>
      {/* `relative` makes this box the cells' offsetParent; `isolate` keeps the sticky cells under the sticky search bar. */}
      <div ref={boxRef} className={cn('relative isolate overflow-auto border-t border-rule', BOX_HEIGHT)}>
        <table className="border-separate border-spacing-0 text-xs leading-tight">
          <thead>
            <tr>
              <th ref={cornerRef} scope="col" className={CORNER}>Entry</th>
              {heads.map(h => (
                <th key={h.id} ref={h.id === startId ? startRef : undefined} scope="col" title={h.title} className={GAME_HEAD}>
                  {h.tag && <span className="block font-bold tracking-[0.04em] text-ink">{h.tag}</span>}
                  {h.sides.map((side, i) => (
                    <span key={i} className={cn('block whitespace-nowrap', side.won && 'font-bold text-ink')}>{side.text}</span>
                  ))}
                  <span className={cn('block whitespace-nowrap', h.live && 'font-bold text-stamp')}>
                    {h.live && <LiveDot />}
                    {h.status}
                  </span>
                </th>
              ))}
              <th scope="col" className={TIEBREAKER_HEAD}>Tiebreaker</th>
            </tr>
          </thead>
          {sections.map(section => (
            <tbody key={section.key}>
              {section.label && (
                <tr>
                  <th
                    scope="rowgroup"
                    colSpan={heads.length + 2}
                    className="border-b border-rule bg-paper-shade py-1.5 text-left font-bold uppercase tracking-[0.06em] text-ink-muted"
                  >
                    {/* Held at the left edge while the sheet scrolls sideways. */}
                    <span className="sticky left-0 inline-block px-1.5 min-[561px]:px-2.5">{section.label}</span>
                  </th>
                </tr>
              )}
              {section.rows.map(row => (
                <SheetRow key={row.entryId} row={row} mine={mineSet.has(row.entryId)} onToggle={onToggleMine} />
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {shown === 0 && <p className="px-4 py-6 text-sm text-ink-muted">No entry matches that name.</p>}
    </>
  )
}

/** One entry's row. Plain cells, no state: a search or a mark re-renders only the rows it changes. */
const SheetRow = memo(function SheetRow({
  row, mine, onToggle,
}: {
  row: SheetRowView
  mine: boolean
  onToggle: (entryId: string) => void
}) {
  return (
    <tr onClick={() => onToggle(row.entryId)} className="group cursor-pointer">
      <th scope="row" className={ENTRY_CELL}>
        <div className="flex min-h-11 flex-col justify-center min-[561px]:grid min-[561px]:grid-cols-[24px_minmax(0,1fr)_auto] min-[561px]:items-center min-[561px]:gap-1.5">
          <span className="hidden font-bold text-ink-muted min-[561px]:block">{row.place}</span>
          {/* Enter and Space click this button; the click reaches the row's handler. */}
          <button
            type="button"
            aria-pressed={mine}
            className="w-full min-w-0 rounded-sm text-left text-xs leading-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ledger min-[561px]:text-[13px]"
          >
            <span className="block truncate min-[561px]:line-clamp-2 min-[561px]:whitespace-normal min-[561px]:[overflow-wrap:anywhere]">
              {mine ? <span className="hl font-bold">{row.name}</span> : row.name}
            </span>
          </button>
          <span className="numeral hidden text-[22px] min-[561px]:block">{row.points}</span>
          <span className="block text-ink-muted min-[561px]:hidden">
            {row.placeText} · <b className="font-bold text-ink">{row.points}</b>
          </span>
        </div>
      </th>
      {row.cells.map(({ gameId, chip }) => {
        const marks = pickMarks(chip)
        return (
          <td key={gameId} className={CELL_BY_TONE[chip.tone]}>
            <b className={marks.team}>{chip.abbr}</b>
            {chip.text && <span className={marks.points}>{chip.text}</span>}
          </td>
        )
      })}
      <td className={CELL}>{row.tiebreaker}</td>
    </tr>
  )
})
