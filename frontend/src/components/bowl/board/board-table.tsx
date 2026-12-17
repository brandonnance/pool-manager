import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { Chip } from '@/lib/bowl/board-view'
import { LiveDot } from './game-strip'
import { CompactPickChip, PickChip } from './pick-chip'

export interface ColumnView {
  id: string
  title: string
  /** Shown only from 561px. */
  wide: boolean
  live: boolean
  next: boolean
  away: string
  home: string
}

export interface StackedChipView {
  /** The game's id. */
  id: string
  /** gameTitle(), read out in place of the column header a phone no longer shows. */
  title: string
  chip: Chip
}

export interface RowView {
  entryId: string
  name: string
  place: number
  /** movement(): null when nothing is live. */
  move: { dir: 'up' | 'down' | 'same'; places: number } | null
  /** One per column, in column order. */
  chips: Chip[]
  /**
   * While the chips stack (stackChips): the chips a phone shows under the name, one per column
   * that is not `wide`, in column order, leaving out a game the entry has no pick on. Else empty.
   */
  phoneChips: StackedChipView[]
  /** plain(total) */
  points: string
  mine: boolean
}

export interface SectionView {
  key: string
  /** A group heading row ('Your entries', 'Everyone · 25 entries'), or none. */
  label: string | null
  rows: RowView[]
}

const WIDE_ONLY = 'hidden min-[561px]:table-cell'
/** A game column while the chips stack under the name: gone under 561px (the complement of min-[561px]). */
const STACKED_AWAY = 'max-[561px]:hidden'
/** Place and points while the chips stack: on the name's line at the top of the row, under 561px. */
const STACKED_FIRST_LINE = 'max-[561px]:align-top'
const placeCell = 'w-[42px] pl-3 pr-1 min-[561px]:w-[52px] min-[561px]:pl-4'
const pointsCell = 'w-[56px] pl-1 pr-3 text-right min-[561px]:w-[68px] min-[561px]:pr-4'

/** The classes that hide a game column's cells, at the widths that column is hidden. */
const columnAway = (column: ColumnView, stacked: boolean) => (column.wide ? WIDE_ONLY : stacked && STACKED_AWAY)

/**
 * The standings: place (with ▲▼ while games are live), entry, one chip per game column, points.
 * A fixed layout: the entry name wraps or clamps inside its cell, so the points stay on screen.
 * A tap anywhere on a row marks the entry as yours; the name is the row's button for the
 * keyboard and assistive tech.
 *
 * `stacked` (stackChips): under 561px the game columns go and each row carries its chips in a
 * wrapping line under the name instead, so the name keeps its width. Only CSS switches the two
 * layouts, so the server and the first client render are the same. From 561px nothing changes.
 */
export function BoardTable({
  columns, sections, stacked, onToggle,
}: {
  columns: ColumnView[]
  sections: SectionView[]
  stacked: boolean
  onToggle: (entryId: string) => void
}) {
  const roomy = columns.length === 1
  const th = 'border-b border-rule-strong bg-paper-shade px-1 py-2 align-bottom text-xs font-bold uppercase leading-tight tracking-[0.04em] text-ink-muted'
  const groupCell = 'border-b border-rule bg-paper-shade'
  return (
    // The columns fit a 375px screen (past two games the chips stack under the name there); only
    // an unusual pile of games at once on a wider screen could need more, and then the table
    // scrolls inside this box, never the page.
    <div className="relative overflow-x-auto">
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            <th scope="col" className={cn(th, placeCell, 'text-left')}>
              <span aria-hidden="true">#</span>
              <span className="sr-only">Place</span>
            </th>
            <th scope="col" className={cn(th, 'text-left')}>Entry</th>
            {columns.map(c => (
              <th key={c.id} scope="col" className={cn(th, 'px-0.5 text-center', roomy ? 'w-[84px]' : 'w-[47px]', columnAway(c, stacked))}>
                <span className="sr-only">{c.title}</span>
                <span aria-hidden="true">
                  {c.live && <LiveDot />}
                  {c.next && <>Next<br /></>}
                  <span className="whitespace-nowrap">{c.away}</span>
                  <br />
                  <span className="whitespace-nowrap">{c.home}</span>
                </span>
              </th>
            ))}
            <th scope="col" className={cn(th, pointsCell)}>
              <span aria-hidden="true">Pts</span>
              <span className="sr-only">Points</span>
            </th>
          </tr>
        </thead>
        {sections.map(section => (
          <tbody key={section.key}>
            {section.label && (
              // The heading spans place and entry, then an empty cell stands under each other
              // column, hidden whenever that column is. A single cell spanning every column would
              // add an empty column on a phone (where some are hidden), which takes half the name's
              // width and stops the header row's shade short of the edge.
              <tr>
                <th
                  scope="rowgroup"
                  colSpan={2}
                  className={cn(groupCell, 'whitespace-nowrap px-3 py-1.5 text-left text-xs font-bold uppercase tracking-[0.06em] text-ink-muted min-[561px]:px-4')}
                >
                  {section.label}
                </th>
                {columns.map(c => (
                  <td key={c.id} aria-hidden="true" className={cn(groupCell, columnAway(c, stacked))} />
                ))}
                <td aria-hidden="true" className={groupCell} />
              </tr>
            )}
            {section.rows.map(row => (
              <BoardRow key={row.entryId} row={row} columns={columns} roomy={roomy} stacked={stacked} onToggle={onToggle} />
            ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}

function BoardRow({
  row, columns, roomy, stacked, onToggle,
}: {
  row: RowView
  columns: ColumnView[]
  roomy: boolean
  stacked: boolean
  onToggle: (entryId: string) => void
}) {
  return (
    <tr onClick={() => onToggle(row.entryId)} className="cursor-pointer border-b border-rule hover:bg-paper-shade motion-safe:transition-colors">
      <td className={cn(placeCell, 'py-1.5 align-middle text-sm font-bold leading-tight', stacked && STACKED_FIRST_LINE)}>
        <FirstLine stacked={stacked}>
          <span className="block">{row.place}</span>
          {row.move && <Movement move={row.move} />}
        </FirstLine>
      </td>
      <td className="px-1 py-1.5 align-middle">
        {/* Enter and Space click this button; the click reaches the row's handler. */}
        <button
          type="button"
          aria-pressed={row.mine}
          className="flex min-h-11 w-full items-center rounded-sm text-left text-sm leading-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ledger min-[561px]:text-[15px]"
        >
          <span className="line-clamp-2 [overflow-wrap:anywhere]">
            {row.mine ? <span className="hl font-bold">{row.name}</span> : row.name}
          </span>
        </button>
        {stacked && row.phoneChips.length > 0 && (
          <ul className="flex flex-wrap gap-1 min-[561px]:hidden">
            {row.phoneChips.map(c => (
              <li key={c.id}>
                <CompactPickChip chip={c.chip} title={c.title} />
              </li>
            ))}
          </ul>
        )}
      </td>
      {row.chips.map((chip, i) => (
        <td key={columns[i].id} className={cn('px-0.5 py-1.5 text-center align-middle', columnAway(columns[i], stacked))}>
          <PickChip chip={chip} roomy={roomy} />
        </td>
      ))}
      <td className={cn(pointsCell, 'numeral py-1.5 align-middle text-[26px]', stacked && STACKED_FIRST_LINE)}>
        <FirstLine stacked={stacked}>{row.points}</FirstLine>
      </td>
    </tr>
  )
}

/**
 * While the chips stack, place and points sit in a box as tall as the name's button (44px),
 * centred in it, so on a phone they line up with the name and not with the middle of the taller
 * row. From 561px the row is no taller than the box, so nothing moves. Otherwise no box at all.
 */
function FirstLine({ stacked, children }: { stacked: boolean; children: ReactNode }) {
  if (!stacked) return <>{children}</>
  return <div className="flex min-h-11 flex-col justify-center">{children}</div>
}

function Movement({ move }: { move: NonNullable<RowView['move']> }) {
  if (move.dir === 'same') {
    return (
      <span className="block text-xs font-bold">
        <span aria-hidden="true" className="text-ink-muted">–</span>
        <span className="sr-only">, no change</span>
      </span>
    )
  }
  const up = move.dir === 'up'
  return (
    <span className="block text-xs font-bold">
      <span aria-hidden="true" className={up ? 'text-ledger' : 'text-ink-muted'}>{up ? '▲' : '▼'}{move.places}</span>
      <span className="sr-only">, {up ? 'up' : 'down'} {move.places}</span>
    </span>
  )
}
