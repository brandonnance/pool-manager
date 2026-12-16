import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { TeamSnap } from '@/lib/bowl/bracket'
import type { BowlGameRow } from '@/lib/bowl/sync'
import { assembleBoard, type Board, type BoardEntryRow } from '@/lib/bowl/board'
import { eliminatedTeams, standings } from '@/lib/bowl/scoring'
import { pool } from '@/lib/bowl/__tests__/helpers'
import { BowlBoard } from '../board/bowl-board'
import { FullSheet } from '../board/full-sheet'

const SLUG = 'office-pool'
const MINE_KEY = `bowl-mine:${SLUG}`
const NOTE = 'Every entry, every pick. Scroll right for later games. Crossed-out playoff picks are teams already eliminated.'

const team = (id: string, abbr: string, name: string): TeamSnap => ({ id, abbr, name, rank: null, logo: null })
const T = {
  a: team('a', 'ALA', 'Alabama'), b: team('b', 'BAY', 'Baylor'), c: team('c', 'CAL', 'California'), d: team('d', 'DUK', 'Duke'),
  m: team('m', 'MIA', 'Miami'), n: team('n', 'NEB', 'Nebraska'), x: team('x', 'XAV', 'Xavier'), y: team('y', 'YAL', 'Yale'), z: team('z', 'ZAG', 'Gonzaga'),
}

function game(over: Partial<BowlGameRow> & { id: string }): BowlGameRow {
  return {
    away_score: null, away_team: null, bowl_pool_id: 'p1', bracket_slot: null, clock: null,
    espn_event_id: null, home_score: null, home_team: null, included: true,
    kickoff_at: null, kickoff_tbd: false, last_synced_at: null, name: 'Some Bowl',
    odds_details: null, odds_provider: null, pending_change: null, period: null, reopened_at: null,
    round: 'bowl', status: 'scheduled', void_reason: null, voided: false, ...over,
  }
}

type Changes = Partial<Record<'gator' | 'sun' | 'peach', Partial<BowlGameRow>>>

/**
 * In board order: Orange (a quarterfinal) is final, Xavier 17, Yale 15, so Yale is out. Gator and
 * Sun are live: Alabama leads Baylor 27-7, Duke leads California 16-10. The Rose Bowl is voided.
 * The Peach Bowl (a semifinal, Xavier v Gonzaga) is next, 7:00 PM Central on Dec 27. The title
 * game has no teams and no kickoff yet.
 */
const games = (change: Changes = {}): BowlGameRow[] => [
  game({ id: 'orange', name: 'Orange Bowl', round: 'qf', bracket_slot: 'QFA', status: 'final', home_team: T.x as never, away_team: T.y as never, home_score: 17, away_score: 15, kickoff_at: '2026-12-27T17:00:00Z' }),
  game({ id: 'gator', name: 'Gator Bowl', status: 'in_progress', home_team: T.a as never, away_team: T.b as never, home_score: 27, away_score: 7, period: 3, clock: '4:12', kickoff_at: '2026-12-27T20:00:00Z', ...change.gator }),
  game({ id: 'sun', name: 'Sun Bowl', status: 'in_progress', home_team: T.c as never, away_team: T.d as never, home_score: 10, away_score: 16, period: 2, clock: '1:05', kickoff_at: '2026-12-27T20:30:00Z', ...change.sun }),
  game({ id: 'rose', name: 'Rose Bowl', voided: true, void_reason: 'Canceled', home_team: T.m as never, away_team: T.n as never, kickoff_at: '2026-12-27T22:00:00Z' }),
  game({ id: 'peach', name: 'Peach Bowl', round: 'sf', bracket_slot: 'SFA', home_team: T.x as never, away_team: T.z as never, kickoff_at: '2026-12-28T01:00:00Z', ...change.peach }),
  game({ id: 'title', name: 'National Championship', round: 'final', bracket_slot: 'F' }),
]

/** [entry name, tiebreaker, picks by game id]. Totals: Alfa 28, Bravo 12, Echo 0, Charlie −14, Delta −28. */
const SPEC: Array<[string, number, Record<string, string>]> = [
  ['Alfa', 45, { orange: 'x', gator: 'a', sun: 'd', rose: 'm', peach: 'x' }],
  ['Bravo', 51, { orange: 'y', gator: 'a', sun: 'c', peach: 'y' }],
  ['Charlie', 38, { gator: 'b', sun: 'd', peach: 'z' }],
  ['Delta', 60, { orange: 'y', gator: 'b', sun: 'c', rose: 'n', peach: 'y' }],
  ['Echo', 55, {}],
]

const entryRow = ([name, tiebreaker, picks]: (typeof SPEC)[number]): BoardEntryRow => ({
  id: `e-${name.toLowerCase()}`,
  entry_name: name,
  tiebreaker,
  picks: Object.entries(picks).map(([game_id, team_id]) => ({ game_id, team_id })),
})

function makeBoard(change: Changes = {}): Board {
  return assembleBoard({
    pool: pool({ public_slug: SLUG, season_year: 2026, lock_at: '2026-12-27T17:00:00Z', last_synced_at: '2026-12-27T21:54:30Z' }),
    poolName: 'Office Pool',
    games: games(change),
    entries: SPEC.map(entryRow),
  })
}

interface SheetOpts { board?: Board; mine?: string[]; query?: string; onToggleMine?: (entryId: string) => void }

function sheet({ board = makeBoard(), mine = [], query = '', onToggleMine = () => {} }: SheetOpts) {
  return (
    <FullSheet
      board={board}
      rows={standings(board.games, board.entries)}
      eliminated={eliminatedTeams(board.games)}
      mine={mine}
      onToggleMine={onToggleMine}
      query={query}
    />
  )
}

function renderSheet(opts: SheetOpts = {}) {
  const view = render(sheet(opts))
  return { ...view, rerenderWith: (next: SheetOpts) => view.rerender(sheet({ ...opts, ...next })) }
}

const table = () => screen.getByRole('table')
const heads = () => within(table()).getAllByRole('columnheader')
const headOf = (title: string) => heads().find(h => h.getAttribute('title') === title)!
/** Entry rows in the order shown (group heading rows have no cells). */
const bodyRows = () => within(table()).getAllByRole('row').filter(r => within(r).queryAllByRole('cell').length > 0)
const nameOf = (row: HTMLElement) => within(row).getByRole('button').textContent
const rowOf = (name: string) => screen.getByRole('button', { name }).closest('tr')!
const entryCell = (name: string) => within(rowOf(name)).getByRole('rowheader')
/** [Orange, Gator, Sun, Rose, Peach, title game, tiebreaker] */
const cellsOf = (name: string) => within(rowOf(name)).getAllByRole('cell')
const cell = (name: string, gameId: 'orange' | 'gator' | 'sun' | 'rose' | 'peach' | 'title') =>
  cellsOf(name)[['orange', 'gator', 'sun', 'rose', 'peach', 'title'].indexOf(gameId)]

beforeEach(() => {
  localStorage.clear()
  // BowlBoard polls its route; no test reaches the network.
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('FullSheet', () => {
  it('has one row per entry in rank order and one column per game plus Tiebreaker', () => {
    renderSheet()
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    const h = heads()
    expect(h).toHaveLength(8)
    expect(h[0]).toHaveTextContent(/^Entry$/)
    expect(h.slice(1, 7).map(x => x.getAttribute('title'))).toEqual(['Orange Bowl', 'Gator Bowl', 'Sun Bowl', 'Rose Bowl', 'Peach Bowl', 'National Championship'])
    expect(h[7]).toHaveTextContent(/^Tiebreaker$/)

    // Its own scrolling box; the header row and the entry column hold still (jsdom has no layout: classes only).
    expect(table().parentElement).toHaveClass('overflow-auto', 'max-h-[calc(100dvh-80px)]')
    for (const head of h) expect(head).toHaveClass('sticky', 'top-0', 'bg-paper-shade')
    expect(h[0]).toHaveClass('left-0', 'z-30')
    expect(entryCell('Alfa')).toHaveClass('sticky', 'left-0', 'z-10', 'bg-paper')

    // Round tag, away then home with scores, then the status.
    expect(headOf('Orange Bowl')).toHaveTextContent(/^QuarterYAL 15XAV 17Final$/)
    expect(headOf('Gator Bowl')).toHaveTextContent(/^BAY 7ALA 27Q3 4:12$/)
    expect(within(headOf('Gator Bowl')).getByText('Q3 4:12')).toHaveClass('text-stamp')
    expect(headOf('Rose Bowl')).toHaveTextContent(/^NEBMIAVoid$/)
    expect(headOf('Peach Bowl')).toHaveTextContent(/^SemiZAGXAV12\/27$/)
    expect(headOf('National Championship')).toHaveTextContent(/^FinalTBDTBDDate TBD$/)

    expect(bodyRows().map(nameOf)).toEqual(['Alfa', 'Bravo', 'Echo', 'Charlie', 'Delta'])
    for (const row of bodyRows()) expect(within(row).getAllByRole('cell')).toHaveLength(7)
    expect(cellsOf('Alfa').at(-1)).toHaveTextContent(/^45$/)
    expect(cellsOf('Delta').at(-1)).toHaveTextContent(/^60$/)
  })

  it('shows place and points beside the name, and under it in the slim column on a phone', () => {
    renderSheet()
    const delta = entryCell('Delta')
    expect(delta).toHaveClass('sticky', 'left-0', 'w-[112px]', 'min-[561px]:w-[220px]')
    expect(within(delta).getByText('5')).toHaveClass('hidden', 'min-[561px]:block')
    expect(within(delta).getByText('−28', { selector: '.numeral' })).toHaveClass('hidden', 'min-[561px]:block')
    const slim = within(delta).getByText((_, el) => el?.textContent === '5th · −28' && el.tagName === 'SPAN')
    expect(slim).toHaveClass('min-[561px]:hidden')
    expect(within(entryCell('Alfa')).getByText((_, el) => el?.textContent === '1st · 28' && el.tagName === 'SPAN')).toBeInTheDocument()
  })

  it('shows each pick with its points and a real minus sign', () => {
    renderSheet()
    expect(cell('Alfa', 'gator')).toHaveTextContent(/^ALA\+20$/)
    expect(cell('Alfa', 'gator')).toHaveClass('bg-hl-green')
    expect(cell('Alfa', 'sun')).toHaveTextContent(/^DUK\+6$/)
    expect(cell('Alfa', 'orange')).toHaveTextContent(/^XAV\+2$/)
    expect(cell('Alfa', 'orange')).toHaveClass('bg-hl-green')

    expect(cell('Delta', 'gator')).toHaveTextContent(/^BAY−20$/)
    expect(cell('Delta', 'gator')).toHaveClass('bg-hl-pink')
    expect(cell('Delta', 'sun')).toHaveTextContent(/^CAL−6$/)
    expect(cell('Delta', 'orange')).toHaveTextContent(/^YAL−2$/)
    expect(cell('Delta', 'orange')).toHaveClass('bg-hl-pink')

    // A pick in a game not yet played: the team alone, no fill.
    expect(cell('Alfa', 'peach')).toHaveTextContent(/^XAV$/)
    expect(cell('Alfa', 'peach')).not.toHaveClass('bg-hl-green')
    expect(cell('Alfa', 'peach')).not.toHaveClass('bg-hl-pink')

    expect(within(entryCell('Delta')).getByText('−28', { selector: '.numeral' })).toBeInTheDocument()
    expect(table().textContent).not.toContain('-')
  })

  it('crosses out an eliminated playoff pick and shows the margin it lost once that game has a score', () => {
    const { rerenderWith } = renderSheet()
    const peach = () => cell('Bravo', 'peach')
    expect(peach()).toHaveTextContent(/^YALout$/)
    expect(within(peach()).getByText('YAL')).toHaveClass('line-through', 'text-ink-muted')
    expect(within(peach()).getByText('out')).toHaveClass('text-stamp')
    expect(peach()).not.toHaveClass('bg-hl-pink')

    rerenderWith({ board: makeBoard({ peach: { status: 'in_progress', home_score: 14, away_score: 7, period: 2, clock: '3:00' } }) })
    expect(peach()).toHaveTextContent(/^YAL−7$/)
    expect(within(peach()).getByText('YAL')).toHaveClass('line-through')
    expect(within(peach()).getByText('−7')).not.toHaveClass('text-stamp')
    expect(peach()).toHaveClass('bg-hl-pink')
    expect(cell('Alfa', 'peach')).toHaveTextContent(/^XAV\+7$/)
    expect(within(entryCell('Bravo')).getByText('5', { selector: '.numeral' })).toBeInTheDocument()
  })

  it('shows — for a missing pick and void for a voided game', () => {
    renderSheet()
    for (const gameId of ['orange', 'gator', 'sun', 'peach', 'title'] as const) {
      expect(cell('Echo', gameId)).toHaveTextContent(/^—$/)
      expect(cell('Echo', gameId)).toHaveClass('text-ink-muted')
    }
    expect(cell('Charlie', 'orange')).toHaveTextContent(/^—$/)
    expect(cell('Alfa', 'title')).toHaveTextContent(/^—$/)

    expect(cell('Alfa', 'rose')).toHaveTextContent(/^MIAvoid$/)
    expect(cell('Alfa', 'rose')).toHaveClass('text-ink-muted')
    expect(cell('Delta', 'rose')).toHaveTextContent(/^NEBvoid$/)
    expect(cell('Echo', 'rose')).toHaveTextContent(/^—$/)
  })

  it('marks the winner in a final game column header', () => {
    const { rerenderWith } = renderSheet()
    expect(within(headOf('Orange Bowl')).getByText('XAV 17')).toHaveClass('font-bold', 'text-ink')
    expect(within(headOf('Orange Bowl')).getByText('YAL 15')).not.toHaveClass('font-bold')
    // Alabama leads a live game: no winner yet.
    expect(within(headOf('Gator Bowl')).getByText('ALA 27')).not.toHaveClass('font-bold')

    rerenderWith({ board: makeBoard({ gator: { status: 'final' } }) })
    expect(within(headOf('Gator Bowl')).getByText('ALA 27')).toHaveClass('font-bold')
    expect(within(headOf('Gator Bowl')).getByText('BAY 7')).not.toHaveClass('font-bold')
    expect(within(headOf('Gator Bowl')).getByText('Final')).toBeInTheDocument()
  })

  it('groups "Your entries" above "Everyone" and repeats them in the list', async () => {
    const user = userEvent.setup()
    const onToggleMine = vi.fn()
    renderSheet({ mine: ['e-delta', 'e-alfa'], onToggleMine })
    const yours = screen.getByText('Your entries').closest('th')!
    expect(yours).toHaveAttribute('colspan', '8')
    expect(screen.getByText('Everyone · 5 entries')).toBeInTheDocument()
    // Yours in rank order, then everyone, yours included.
    expect(bodyRows().map(nameOf)).toEqual(['Alfa', 'Delta', 'Alfa', 'Bravo', 'Echo', 'Charlie', 'Delta'])

    const deltas = screen.getAllByRole('button', { name: 'Delta' })
    expect(deltas).toHaveLength(2)
    for (const d of deltas) {
      expect(d).toHaveAttribute('aria-pressed', 'true')
      expect(within(d).getByText('Delta')).toHaveClass('hl')
    }
    expect(deltas[0].closest('tr')!.textContent).toBe(deltas[1].closest('tr')!.textContent)
    expect(screen.getByRole('button', { name: 'Bravo' })).toHaveAttribute('aria-pressed', 'false')

    // A tap anywhere on a row marks or unmarks it; from the keyboard, Enter on the name.
    await user.click(cell('Bravo', 'sun'))
    expect(onToggleMine).toHaveBeenLastCalledWith('e-bravo')
    screen.getByRole('button', { name: 'Echo' }).focus()
    await user.keyboard('{Enter}')
    expect(onToggleMine).toHaveBeenLastCalledWith('e-echo')
    expect(onToggleMine).toHaveBeenCalledTimes(2)
  })

  it('filters by the search text', () => {
    const { rerenderWith } = renderSheet({ mine: ['e-delta'], query: ' A ' })
    // Each match keeps its true place; no group while searching.
    expect(bodyRows().map(nameOf)).toEqual(['Alfa', 'Bravo', 'Charlie', 'Delta'])
    expect(screen.queryByText('Your entries')).not.toBeInTheDocument()
    expect(within(entryCell('Charlie')).getByText('4')).toBeInTheDocument()

    rerenderWith({ query: 'zzz' })
    expect(screen.getByText('No entry matches that name.')).toBeInTheDocument()
    expect(bodyRows()).toHaveLength(0)
    // The header stays, so the sheet keeps its scroll position.
    expect(heads()).toHaveLength(8)

    rerenderWith({ query: '' })
    expect(screen.queryByText('No entry matches that name.')).not.toBeInTheDocument()
    expect(bodyRows().map(nameOf)).toEqual(['Delta', 'Alfa', 'Bravo', 'Echo', 'Charlie', 'Delta'])
  })

  it('scrolls to the first live game on first show and keeps the scroll position on a new board', () => {
    // jsdom has no layout: the entry column is 112px wide and each game column 60px.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this instanceof HTMLTableCellElement && this.cellIndex === 0 ? 112 : 60
    })
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
      return this instanceof HTMLTableCellElement && this.cellIndex > 0 ? 112 + (this.cellIndex - 1) * 60 : 0
    })

    const { rerenderWith } = renderSheet()
    const box = table().parentElement!
    // The Gator Bowl, the first live game, is the second game column: it now sits beside the entry column.
    expect(box.scrollLeft).toBe(60)

    // The reader scrolls on; a poll brings a new board where the Gator Bowl is final.
    box.scrollLeft = 300
    rerenderWith({ board: makeBoard({ gator: { status: 'final' }, sun: { home_score: 13 } }) })
    expect(within(headOf('Gator Bowl')).getByText('Final')).toBeInTheDocument()
    expect(box.scrollLeft).toBe(300)

    // Nothing live: the first game not final, past the voided Rose Bowl, is the Peach Bowl.
    cleanup()
    renderSheet({ board: makeBoard({ gator: { status: 'final' }, sun: { status: 'final' } }) })
    expect(table().parentElement!.scrollLeft).toBe(240)
  })

  it('knows how far down the page it starts, so a desktop box can end inside the window, and keeps up when that changes', () => {
    let top = 332
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top }) as DOMRect)
    const observed: Array<{ el: Element; fire: () => void }> = []
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(private cb: () => void) {}
      observe(el: Element) { observed.push({ el, fire: this.cb }) }
      disconnect = disconnect
    })
    vi.stubGlobal('scrollY', 100)

    const { unmount } = renderSheet()
    const startsAt = () => table().parentElement!.style.getPropertyValue('--sheet-top')
    expect(startsAt()).toBe('432px')

    // The winner banner appears above the sheet and pushes it down.
    top = 400
    expect(observed.map(o => o.el)).toEqual([document.body])
    observed[0].fire()
    expect(startsAt()).toBe('500px')

    unmount()
    expect(disconnect).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })
})

describe('BowlBoard tabs', () => {
  it('switches from the Leaderboard tab to The full sheet and back, keeping search and marked entries', async () => {
    const user = userEvent.setup()
    const { container } = render(<BowlBoard initial={makeBoard()} />)
    const [boardTab, sheetTab] = within(screen.getByRole('tablist')).getAllByRole('tab')
    expect(boardTab).toHaveTextContent('Leaderboard')
    expect(sheetTab).toHaveTextContent('The full sheet')
    expect(boardTab).toHaveAttribute('aria-selected', 'true')
    expect(sheetTab).toHaveAttribute('aria-selected', 'false')
    expect(container.querySelector('[data-shell-wide]')).toBeNull()

    // Mark Delta and search on the leaderboard.
    await user.click(screen.getByRole('button', { name: 'Delta' }))
    const search = screen.getByRole('searchbox', { name: 'Find an entry by name' })
    await user.type(search, 'lf')
    expect(bodyRows().map(nameOf)).toEqual(['Alfa'])

    await user.click(sheetTab)
    expect(sheetTab).toHaveAttribute('aria-selected', 'true')
    const panel = screen.getByRole('tabpanel', { name: 'The full sheet' })
    expect(panel).toHaveAttribute('data-shell-wide')
    expect(container.querySelectorAll('[data-shell-wide]')).toHaveLength(1)
    expect(within(panel).getByText(NOTE)).toBeInTheDocument()
    expect(within(panel).getAllByRole('columnheader')).toHaveLength(8)
    // The search carried over.
    expect(search).toHaveValue('lf')
    expect(bodyRows().map(nameOf)).toEqual(['Alfa'])
    // So did the marked entry.
    await user.clear(search)
    expect(screen.getByText('Your entries')).toBeInTheDocument()
    expect(bodyRows().map(nameOf).slice(0, 2)).toEqual(['Delta', 'Alfa'])

    // Mark Echo on the sheet, then go back with the arrow key.
    await user.click(cell('Echo', 'gator'))
    await user.click(sheetTab)
    await user.keyboard('{ArrowLeft}')
    expect(boardTab).toHaveFocus()
    expect(boardTab).toHaveAttribute('aria-selected', 'true')
    expect(container.querySelector('[data-shell-wide]')).toBeNull()
    expect(screen.getByText(/^Points count live games/)).toBeInTheDocument()
    expect(bodyRows().map(nameOf).slice(0, 3)).toEqual(['Echo', 'Delta', 'Alfa'])
    expect(localStorage.getItem(MINE_KEY)).toBe(JSON.stringify(['e-delta', 'e-echo']))

    // And forward again.
    await user.keyboard('{ArrowRight}')
    expect(sheetTab).toHaveFocus()
    expect(sheetTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'The full sheet' })).toHaveAttribute('data-shell-wide')
  })
})
