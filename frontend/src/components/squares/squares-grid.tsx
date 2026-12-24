'use client'

import { Fragment, useState, useRef, useEffect } from 'react'
import { Maximize2, Minimize2, X } from 'lucide-react'
import { SquareCell, MarkSwatch, MARKS } from './square-cell'
import { headerDigits, squaresOn, type GridSize } from '@/lib/squares/grid-size'
import { cn } from '@/lib/utils'
import type { WinningRound } from './square-cell'

// Mobile view modes (sm+ always renders the fit layout regardless of mode):
// - expand: 52px cells, readable names, two-axis scroll with sticky digit headers
// - fit: whole grid in viewport, claimed cells show participant initials
type GridViewMode = 'expand' | 'fit'

const VIEW_MODE_STORAGE_KEY = 'squares-grid-view-mode'

export type LegendMode =
  | 'full_playoff'
  | 'single_game'
  | 'score_change'
  | 'march_madness'
  | 'bowl_season'
  /** College Football Playoff only: the bowl-season legend without the bowl colour */
  | 'cfp'

interface SelectedSquare {
  rowIndex: number
  colIndex: number
  participantName: string
}

// Square type for public-facing squares pool (uses participant_name)
export interface Square {
  id: string | null
  row_index: number
  col_index: number
  participant_name: string | null
  verified: boolean
  user_id?: string | null // Legacy field, unused in current model
}

export interface SquaresGridProps {
  sqPoolId: string
  squares: Square[]
  rowNumbers: number[] | null
  colNumbers: number[] | null
  gridSize: GridSize
  numbersLocked: boolean
  isCommissioner: boolean
  winningSquareRounds?: Map<string, WinningRound>
  liveWinningSquareIds?: Set<string> // Square IDs currently winning from in-progress games
  homeTeamLabel?: string
  awayTeamLabel?: string
  legendMode?: LegendMode
  onSquareClick?: (rowIndex: number, colIndex: number, square: Square | null) => void
  // Controlled selection for external participant list integration
  controlledParticipantName?: string | null
  onParticipantSelect?: (name: string | null) => void
  className?: string
}

export function SquaresGrid({
  sqPoolId,
  squares,
  rowNumbers,
  colNumbers,
  gridSize,
  numbersLocked,
  isCommissioner,
  winningSquareRounds = new Map(),
  liveWinningSquareIds = new Set(),
  homeTeamLabel = 'Home',
  awayTeamLabel = 'Away',
  legendMode = 'full_playoff',
  onSquareClick,
  controlledParticipantName,
  onParticipantSelect,
  className,
}: SquaresGridProps) {
  const [internalSelectedSquare, setInternalSelectedSquare] = useState<SelectedSquare | null>(null)
  const [viewMode, setViewMode] = useState<GridViewMode>('expand')

  // Restore saved preference after mount (avoids SSR hydration mismatch)
  useEffect(() => {
    const stored = localStorage.getItem(VIEW_MODE_STORAGE_KEY)
    if (stored === 'fit' || stored === 'expand') {
      setViewMode(stored)
    }
  }, [])

  const changeViewMode = (mode: GridViewMode) => {
    setViewMode(mode)
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode)
  }

  // Use controlled participant name if provided, otherwise use internal state
  const isControlled = controlledParticipantName !== undefined
  const selectedParticipantName = isControlled
    ? controlledParticipantName
    : internalSelectedSquare?.participantName ?? null
  const tooltipRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)

  // Create a map for quick lookup
  const squareMap = new Map<string, Square>()
  squares.forEach((sq) => {
    squareMap.set(`${sq.row_index}-${sq.col_index}`, sq)
  })

  // Helper to update selection (respects controlled/uncontrolled mode)
  const setSelectedParticipant = (name: string | null) => {
    if (isControlled) {
      onParticipantSelect?.(name)
    } else {
      if (name) {
        // Find a square with this participant to set as selected
        const sq = squares.find((s) => s.participant_name === name)
        if (sq) {
          setInternalSelectedSquare({
            rowIndex: sq.row_index,
            colIndex: sq.col_index,
            participantName: name,
          })
        }
      } else {
        setInternalSelectedSquare(null)
      }
    }
  }

  // Close tooltip when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        selectedParticipantName &&
        tooltipRef.current &&
        !tooltipRef.current.contains(e.target as Node) &&
        gridRef.current &&
        !gridRef.current.contains(e.target as Node)
      ) {
        setSelectedParticipant(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [selectedParticipantName, isControlled])

  const handleSquareClick = (rowIndex: number, colIndex: number) => {
    // Commissioner mode - use the external handler
    if (isCommissioner && onSquareClick) {
      const cellKey = `${rowIndex}-${colIndex}`
      const square = squareMap.get(cellKey) ?? null
      onSquareClick(rowIndex, colIndex, square)
      return
    }

    // Public view - show tooltip for claimed squares
    const cellKey = `${rowIndex}-${colIndex}`
    const square = squareMap.get(cellKey)
    if (square?.participant_name) {
      // Toggle selection - if same participant clicked, close; otherwise open new
      if (selectedParticipantName === square.participant_name) {
        setSelectedParticipant(null)
      } else {
        setSelectedParticipant(square.participant_name)
      }
    } else {
      setSelectedParticipant(null)
    }
  }

  // A 5×5 fits any phone whole, full names included, so it has no Zoom or Fit
  const small = gridSize === 5

  // Count squares for selected participant
  const selectedParticipantSquareCount = selectedParticipantName
    ? squares.filter((s) => s.participant_name === selectedParticipantName).length
    : 0

  // Calculate statistics
  const totalSquares = squaresOn(gridSize)
  const claimedSquares = squares.filter((s) => s.participant_name).length
  const verifiedSquares = squares.filter((s) => s.verified).length
  const availableSquares = totalSquares - claimedSquares

  return (
    <div className={cn('space-y-4', className)}>
      {/* Statistics row + mobile view toggle */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
          <span>
            <strong className="text-foreground">{claimedSquares}</strong> claimed
          </span>
          <span>
            <strong className="text-foreground">{availableSquares}</strong> available
          </span>
          {isCommissioner && (
            <span>
              <strong className="text-ledger">{verifiedSquares}</strong> verified
            </span>
          )}
        </div>
        {!small && <div className="flex sm:hidden items-stretch rounded-md border border-field bg-paper p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => changeViewMode('expand')}
            aria-pressed={viewMode === 'expand'}
            className={cn(
              'flex min-h-11 items-center gap-1.5 rounded-sm px-3 text-sm font-semibold',
              viewMode === 'expand'
                ? 'bg-primary text-primary-foreground'
                : 'text-ink-muted'
            )}
          >
            <Maximize2 className="size-4" />
            Zoom
          </button>
          <button
            type="button"
            onClick={() => changeViewMode('fit')}
            aria-pressed={viewMode === 'fit'}
            className={cn(
              'flex min-h-11 items-center gap-1.5 rounded-sm px-3 text-sm font-semibold',
              viewMode === 'fit'
                ? 'bg-primary text-primary-foreground'
                : 'text-ink-muted'
            )}
          >
            <Minimize2 className="size-4" />
            Fit
          </button>
        </div>}
      </div>

      {/* Tooltip for selected participant */}
      {selectedParticipantName && (
        <div
          ref={tooltipRef}
          className="mb-3 flex items-center justify-between gap-4 rounded-md border border-rule bg-paper-shade p-3"
        >
          <div>
            <p className="font-bold text-ink"><span className="hl">{selectedParticipantName}</span></p>
            <p className="text-sm text-muted-foreground">
              {selectedParticipantSquareCount} square{selectedParticipantSquareCount !== 1 ? 's' : ''} (highlighted on the grid)
            </p>
          </div>
          <button
            onClick={() => setSelectedParticipant(null)}
            className="flex size-11 items-center justify-center rounded-md text-ink-muted hover:bg-paper hover:text-ink"
            aria-label="Clear highlight"
          >
            <X className="size-5" />
          </button>
        </div>
      )}

      {/* Fit, and a 5×5, take back most of the card's side padding on a phone: every pixel goes to the squares */}
      <div className={small ? '-mx-5 max-w-[640px] sm:mx-0' : viewMode === 'fit' ? '-mx-5 sm:mx-0' : '-mx-4 px-4 sm:mx-0 sm:px-0'}>
        {/* Away team axis label */}
        <div className="flex items-center justify-center mb-1 sm:mb-2 ml-7 sm:ml-10">
          <div className="flex items-center gap-1.5 text-ink">
            <span className="font-display text-lg sm:text-xl uppercase leading-none tracking-[0.06em]">
              {awayTeamLabel}
            </span>
            <span aria-hidden="true" className="text-sm sm:text-base">→</span>
          </div>
        </div>

        <div className="flex">
          {/* Home team axis label */}
          <div className="flex items-center justify-center mr-1 sm:mr-2 w-6 sm:w-8">
            <div className="flex flex-col items-center gap-1 text-ink">
              <span
                className="font-display text-lg sm:text-xl uppercase leading-none tracking-[0.06em]"
                style={{ writingMode: 'vertical-rl', textOrientation: 'mixed' }}
              >
                {homeTeamLabel}
              </span>
              <span aria-hidden="true" className="text-sm sm:text-base">↓</span>
            </div>
          </div>

          {/* Scroll container holds only the grid so sticky digit headers pin to its edges.
              Expand mode scrolls both axes on mobile; sm+ always renders the fit layout. */}
          {/* min-w-0 lets this flex item shrink below the grid's width so the
              grid scrolls inside it instead of stretching the page */}
          <div
            ref={gridRef}
            className={cn(
              'flex-1 min-w-0 overflow-auto overscroll-contain pb-2',
              !small && viewMode === 'expand' && 'max-h-[70vh] sm:max-h-none'
            )}
          >
            <div
              className={cn(
                'grid gap-px bg-rule-strong p-px rounded-[2px]',
                small
                  ? 'grid-cols-[44px_repeat(5,minmax(0,1fr))] grid-rows-[36px] sm:grid-cols-[56px_repeat(5,minmax(0,1fr))] sm:grid-rows-[40px]'
                  : viewMode === 'expand'
                  ? 'grid-cols-[44px_repeat(10,72px)] grid-rows-[44px_repeat(10,72px)] sm:grid-cols-[minmax(28px,32px)_repeat(10,minmax(28px,1fr))] sm:grid-rows-[minmax(28px,32px)_repeat(10,minmax(28px,1fr))] w-max sm:w-auto'
                  : // Below sm the columns share the width, however narrow, so all ten always show
                    'grid-cols-[repeat(11,minmax(0,1fr))] sm:grid-cols-[minmax(28px,32px)_repeat(10,minmax(28px,1fr))] sm:grid-rows-[minmax(28px,32px)_repeat(10,minmax(28px,1fr))]'
              )}
            >
              {/* Top-left corner cell - empty */}
              <div className="bg-paper-shade sticky top-0 left-0 z-30" />

              {/* Column headers (Away team score - 0-9) */}
              {Array.from({ length: gridSize }, (_, colIdx) => (
                <div
                  key={`col-header-${colIdx}`}
                  className={cn(
                    'numeral bg-paper-shade flex items-center justify-center text-xl max-sm:leading-none sm:text-2xl text-ink sticky top-0 z-20'
                  )}
                >
                  {numbersLocked && colNumbers ? headerDigits(colNumbers, colIdx, gridSize) : '?'}
                </div>
              ))}

              {/* Rows */}
              {Array.from({ length: gridSize }, (_, rowIdx) => (
                <Fragment key={`row-${rowIdx}`}>
                  {/* Row header (Home team score - 0-9) */}
                  <div
                    key={`row-header-${rowIdx}`}
                    className={cn(
                      'numeral bg-paper-shade flex items-center justify-center text-xl max-sm:leading-none sm:text-2xl text-ink sticky left-0 z-20'
                    )}
                  >
                    {numbersLocked && rowNumbers ? headerDigits(rowNumbers, rowIdx, gridSize) : '?'}
                  </div>

                  {/* Square cells for this row */}
                  {Array.from({ length: gridSize }, (_, colIdx) => {
                    const cellKey = `${rowIdx}-${colIdx}`
                    const square = squareMap.get(cellKey)
                    // Highlight if this square belongs to selected participant
                    const isHighlighted = selectedParticipantName
                      ? square?.participant_name === selectedParticipantName
                      : false

                    return (
                      <SquareCell
                        key={cellKey}
                        rowIndex={rowIdx}
                        colIndex={colIdx}
                        participantName={square?.participant_name ?? null}
                        verified={square?.verified ?? false}
                        isCommissioner={isCommissioner}
                        winningRound={square?.id ? winningSquareRounds.get(square.id) ?? null : null}
                        isLiveWinning={square?.id ? liveWinningSquareIds.has(square.id) : false}
                        isHighlighted={isHighlighted}
                        mobileInitials={!small && viewMode === 'fit'}
                        twoLineNames={small}
                        className={small || viewMode === 'expand' ? 'text-xs' : undefined}
                        onClick={() => handleSquareClick(rowIdx, colIdx)}
                      />
                    )
                  })}
                </Fragment>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Legend — same marks the grid uses */}
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs sm:text-sm text-ink-muted">
        <LegendItem swatch={<MarkSwatch mark="open" />} label="Open" />
        <LegendItem swatch={<MarkSwatch mark="claimed" />} label="Claimed" />
        {isCommissioner && <LegendItem swatch={<MarkSwatch mark="unverified" />} label="Not verified" />}
        {legendItems(legendMode).map(([key, label]) => (
          <LegendItem key={key} swatch={<MarkSwatch mark={MARKS[key]} />} label={label} />
        ))}
      </ul>
    </div>
  )
}

type MarkKey = keyof typeof MARKS

function legendItems(mode: LegendMode): Array<[MarkKey, string]> {
  switch (mode) {
    case 'full_playoff':
      return [
        ['wild_card', 'Wild card'],
        ['divisional', 'Divisional'],
        ['conference', 'Conference'],
        ['super_bowl_halftime', 'Super Bowl half'],
        ['super_bowl', 'Super Bowl (circled)'],
      ]
    case 'march_madness':
      return [
        ['mm_r64', 'Round of 64'],
        ['mm_r32', 'Round of 32'],
        ['mm_s16', 'Sweet 16'],
        ['mm_e8', 'Elite 8'],
        ['mm_f4', 'Final Four'],
        ['mm_final', 'Championship (circled)'],
      ]
    case 'bowl_season':
      // Bowl season pays halftime per game and keeps one colour, so no championship-half line
      return [['cfb_bowl', 'Bowl game'], ...legendItems('cfp').filter(([key]) => key !== 'cfp_final_halftime')]
    case 'cfp':
      // Playoff-only pools pay halftime on the championship (bowl-season.ts), so its half gets a line
      return [
        ['cfp_r1', 'Playoff first round'],
        ['cfp_qf', 'Quarterfinal'],
        ['cfp_sf', 'Semifinal'],
        ['cfp_final_halftime', 'Championship half'],
        ['cfp_final', 'Championship (circled)'],
      ]
    case 'score_change':
      return [
        ['score_change_forward', 'Won'],
        ['score_change_reverse', 'Won reverse (folded corner)'],
        ['score_change_both', 'Won both ways'],
        ['score_change_final', 'Final score (circled)'],
      ]
    default:
      return [['single_game', 'Winner']]
  }
}

function LegendItem({ swatch, label }: { swatch: React.ReactNode; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      {swatch}
      <span>{label}</span>
    </li>
  )
}
