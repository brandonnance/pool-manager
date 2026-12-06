import { cn } from '@/lib/utils'
import type { Chip } from '@/lib/bowl/board-view'
import { LiveDot } from './game-strip'
import { PickChip } from './pick-chip'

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

export interface RowView {
  entryId: string
  name: string
  place: number
  /** movement(): null when nothing is live. */
  move: { dir: 'up' | 'down' | 'same'; places: number } | null
  /** One per column, in column order. */
  chips: Chip[]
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
const placeCell = 'w-[42px] pl-3 pr-1 min-[561px]:w-[52px] min-[561px]:pl-4'
const pointsCell = 'w-[56px] pl-1 pr-3 text-right min-[561px]:w-[68px] min-[561px]:pr-4'

/**
 * The standings: place (with ▲▼ while games are live), entry, one chip per game column, points.
 * A fixed layout: the entry name wraps or clamps inside its cell, so the points stay on screen.
 * A tap anywhere on a row marks the entry as yours; the name is the row's button for the
 * keyboard and assistive tech.
 */
export function BoardTable({
  columns, sections, onToggle,
}: {
  columns: ColumnView[]
  sections: SectionView[]
  onToggle: (entryId: string) => void
}) {
  const roomy = columns.length === 1
  const span = columns.length + 3
  const th = 'border-b border-rule-strong bg-paper-shade px-1 py-2 align-bottom text-xs font-bold uppercase leading-tight tracking-[0.04em] text-ink-muted'
  return (
    // The columns fit a 375px screen; only an unusual pile of games at once could need more,
    // and then the table scrolls inside this box, never the page.
    <div className="overflow-x-auto">
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            <th scope="col" className={cn(th, placeCell, 'text-left')}>
              <span aria-hidden="true">#</span>
              <span className="sr-only">Place</span>
            </th>
            <th scope="col" className={cn(th, 'text-left')}>Entry</th>
            {columns.map(c => (
              <th key={c.id} scope="col" className={cn(th, 'px-0.5 text-center', roomy ? 'w-[84px]' : 'w-[47px]', c.wide && WIDE_ONLY)}>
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
              <tr>
                <th
                  scope="rowgroup"
                  colSpan={span}
                  className="border-b border-rule bg-paper-shade px-3 py-1.5 text-left text-xs font-bold uppercase tracking-[0.06em] text-ink-muted min-[561px]:px-4"
                >
                  {section.label}
                </th>
              </tr>
            )}
            {section.rows.map(row => (
              <BoardRow key={row.entryId} row={row} columns={columns} roomy={roomy} onToggle={onToggle} />
            ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}

function BoardRow({ row, columns, roomy, onToggle }: { row: RowView; columns: ColumnView[]; roomy: boolean; onToggle: (entryId: string) => void }) {
  return (
    <tr onClick={() => onToggle(row.entryId)} className="cursor-pointer border-b border-rule hover:bg-paper-shade motion-safe:transition-colors">
      <td className={cn(placeCell, 'py-1.5 align-middle text-sm font-bold leading-tight')}>
        <span className="block">{row.place}</span>
        {row.move && <Movement move={row.move} />}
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
      </td>
      {row.chips.map((chip, i) => (
        <td key={columns[i].id} className={cn('px-0.5 py-1.5 text-center align-middle', columns[i].wide && WIDE_ONLY)}>
          <PickChip chip={chip} roomy={roomy} />
        </td>
      ))}
      <td className={cn(pointsCell, 'numeral py-1.5 align-middle text-[26px]')}>{row.points}</td>
    </tr>
  )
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
