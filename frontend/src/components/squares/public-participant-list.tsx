'use client'

import { useState, useMemo, useId } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { squaresOn, type GridSize } from '@/lib/squares/grid-size'
import { cn } from '@/lib/utils'
import type { Square } from './squares-grid'

interface Participant {
  name: string
  totalSquares: number
}

interface PublicParticipantListProps {
  squares: Square[]
  gridSize: GridSize
  selectedParticipantName: string | null
  onSelectParticipant: (name: string | null) => void
  className?: string
}

/**
 * "Find your squares": type a name (or open the full list) and tap it to
 * highlight that person's squares on the grid.
 */
export function PublicParticipantList({
  squares,
  gridSize,
  selectedParticipantName,
  onSelectParticipant,
  className,
}: PublicParticipantListProps) {
  const [isExpanded, setIsExpanded] = useState(false)
  const [query, setQuery] = useState('')
  const inputId = useId()
  const listId = useId()

  // Aggregate participant data from squares
  const participants = useMemo(() => {
    const participantMap = new Map<string, Participant>()

    squares.forEach((square) => {
      if (!square.participant_name) return

      const lowerName = square.participant_name.toLowerCase()
      const existing = participantMap.get(lowerName)

      if (existing) {
        existing.totalSquares++
      } else {
        participantMap.set(lowerName, {
          name: square.participant_name, // Preserve original casing from first occurrence
          totalSquares: 1,
        })
      }
    })

    // Sort by name
    return Array.from(participantMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    )
  }, [squares])

  const trimmed = query.trim().toLowerCase()
  const matches = trimmed
    ? participants.filter((p) => p.name.toLowerCase().includes(trimmed))
    : participants
  const showList = isExpanded || trimmed.length > 0

  const select = (participantName: string) => {
    // Toggle selection - if same participant tapped, deselect
    onSelectParticipant(selectedParticipantName === participantName ? null : participantName)
  }

  if (participants.length === 0) {
    return null
  }

  const claimed = squares.filter((s) => s.participant_name).length

  return (
    <div className={cn('rounded-md border border-rule bg-paper-shade', className)}>
      <div className="flex flex-wrap items-end gap-3 p-3 sm:p-4">
        <div className="min-w-0 flex-1 basis-56">
          <label htmlFor={inputId} className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
            Find your squares
          </label>
          <div className="relative mt-1.5">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
            <input
              id={inputId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type your name"
              autoComplete="off"
              aria-controls={listId}
              className="h-11 w-full rounded-md border border-field bg-paper pl-9 pr-3 text-base outline-none focus-visible:border-ledger focus-visible:ring-[3px] focus-visible:ring-ledger/25"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          aria-expanded={isExpanded}
          aria-controls={listId}
          className="flex h-11 items-center gap-2 rounded-md px-3 text-sm font-semibold text-ink hover:bg-paper"
        >
          Everyone ({participants.length})
          <ChevronDown className={cn('size-4 transition-transform', isExpanded && 'rotate-180')} />
        </button>
      </div>

      {showList && (
        <div id={listId} className="border-t border-rule">
          {matches.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-muted">No one named &ldquo;{query.trim()}&rdquo; has a square.</p>
          ) : (
            <ul className="max-h-72 divide-y divide-rule overflow-y-auto bg-paper">
              {matches.map((participant) => {
                const isSelected = selectedParticipantName === participant.name
                return (
                  <li key={participant.name.toLowerCase()}>
                    <button
                      type="button"
                      onClick={() => select(participant.name)}
                      aria-pressed={isSelected}
                      className={cn(
                        'flex min-h-11 w-full items-center justify-between gap-4 px-4 text-left text-sm transition-colors hover:bg-paper-shade',
                        isSelected && 'bg-ledger-tint'
                      )}
                    >
                      <span className={cn('font-medium', isSelected && 'font-bold')}>
                        {isSelected ? <span className="hl">{participant.name}</span> : participant.name}
                      </span>
                      <span className="shrink-0 text-ink-muted">
                        <span className="numeral text-lg text-ink">{participant.totalSquares}</span>{' '}
                        square{participant.totalSquares !== 1 ? 's' : ''}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="border-t border-rule px-4 py-2 text-xs text-ink-muted">
            {claimed} of {squaresOn(gridSize)} squares claimed · tap a name to highlight their squares
          </p>
        </div>
      )}
    </div>
  )
}
