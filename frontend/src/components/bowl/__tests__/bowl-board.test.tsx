import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { TeamSnap } from '@/lib/bowl/bracket'
import type { BowlGameRow } from '@/lib/bowl/sync'
import { assembleBoard, type Board, type BoardEntryRow } from '@/lib/bowl/board'
import { pool } from '@/lib/bowl/__tests__/helpers'
import { BowlBoard } from '../board/bowl-board'

const SLUG = 'office-pool'
const MINE_KEY = `bowl-mine:${SLUG}`
const NOW = new Date('2026-12-27T21:55:00Z') // 3:55 PM Central
const FRESH = '2026-12-27T21:54:30Z' // 3:54 PM Central, 30 seconds before NOW
const OLD = '2026-12-27T21:50:00Z' // 3:50 PM Central, 5 minutes before NOW

const team = (id: string, abbr: string, name: string): TeamSnap => ({ id, abbr, name, rank: null, logo: null })
const T = {
  a: team('a', 'ALA', 'Alabama'), b: team('b', 'BAY', 'Baylor'), c: team('c', 'CAL', 'California'),
  d: team('d', 'DUK', 'Duke'), x: team('x', 'XAV', 'Xavier'), y: team('y', 'YAL', 'Yale'), z: team('z', 'ZAG', 'Gonzaga'),
  e: team('e', 'EMU', 'Eastern Michigan'), f: team('f', 'FLA', 'Florida'),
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

/**
 * Orange (a quarterfinal) is final: Xavier 17, Yale 15, so Yale is out. Gator and Sun are live:
 * Alabama leads Baylor 27-7 (margin 20), Duke leads California 16-10 (margin 6). The Peach Bowl
 * (a semifinal, Xavier v Gonzaga) is next.
 */
const games = (live: 'in_progress' | 'final' = 'in_progress', opts: { rose?: boolean; final?: string[] } = {}): BowlGameRow[] => [
  game({ id: 'orange', name: 'Orange Bowl', round: 'qf', bracket_slot: 'QFA', status: 'final', home_team: T.x as never, away_team: T.y as never, home_score: 17, away_score: 15, kickoff_at: '2026-12-27T17:00:00Z' }),
  game({ id: 'gator', name: 'Gator Bowl', status: live, home_team: T.a as never, away_team: T.b as never, home_score: 27, away_score: 7, period: 3, clock: '4:12', kickoff_at: '2026-12-27T20:00:00Z' }),
  game({ id: 'sun', name: 'Sun Bowl', status: live, home_team: T.c as never, away_team: T.d as never, home_score: 10, away_score: 16, period: 2, clock: '1:05', kickoff_at: '2026-12-27T20:30:00Z' }),
  // With `rose`: a third live game, a quarterfinal. Eastern Michigan leads Florida 14-10 (margin 4).
  ...(opts.rose
    ? [game({ id: 'rose', name: 'Rose Bowl', round: 'qf', bracket_slot: 'QFB', status: live, home_team: T.e as never, away_team: T.f as never, home_score: 14, away_score: 10, period: 1, clock: '2:00', kickoff_at: '2026-12-27T21:00:00Z' })]
    : []),
  game({ id: 'peach', name: 'Peach Bowl', round: 'sf', bracket_slot: 'SFA', home_team: T.x as never, away_team: T.z as never, kickoff_at: '2026-12-28T01:00:00Z' }),
  // `final` ends the games named (the Peach Bowl, unplayed, ends Xavier 21, Gonzaga 14).
].map(g => (opts.final?.includes(g.id) ? { ...g, status: 'final', home_score: g.home_score ?? 21, away_score: g.away_score ?? 14 } : g))

/**
 * [entry name, Gator pick, Sun pick, Orange pick] ('-' = no pick). Each entry takes its Orange
 * pick into the Peach Bowl too (Yale pickers are out there); one with no Orange pick has Gonzaga.
 * Totals: Gator ±20, Sun ±6, Orange ±2, so every entry has its own total except Bravo and
 * Charlie (26 each). Base (finals only) is the Orange pick alone.
 */
const SPEC: Array<[string, string, string, string]> = [
  ['Alfa', 'a', 'd', 'x'], //      28   base rank 1
  ['Bravo', 'a', 'd', '-'], //     26   base rank 10
  ['Charlie', 'a', 'd', '-'], //   26
  ['Delta', 'a', 'd', 'y'], //     24   base rank 18: up 14
  ['Echo', 'a', '-', 'x'], //      22   base rank 1: down 4
  ['Foxtrot', 'a', '-', '-'], //   20
  ['Golf', 'a', '-', 'y'], //      18
  ['Hotel', 'a', 'c', 'x'], //     16
  ['India', 'a', 'c', '-'], //     14
  ['Juliett', 'a', 'c', 'y'], //   12
  ['Kilo', '-', 'd', 'x'], //       8
  ['Lima', '-', 'd', '-'], //       6
  ['Mike', '-', 'd', 'y'], //       4
  ['November', '-', '-', 'x'], //   2
  ['Oscar', '-', '-', '-'], //      0
  ['Papa', '-', '-', 'y'], //      −2
  ['Quebec', '-', 'c', 'x'], //    −4
  ['Romeo', '-', 'c', '-'], //     −6
  ['Sierra', '-', 'c', 'y'], //    −8
  ['Tango', 'b', 'd', 'x'], //    −12
  ['Uniform', 'b', 'd', '-'], //  −14
  ['Victor', 'b', 'd', 'y'], //   −16
  ['Whiskey', 'b', '-', 'x'], //  −18
  ['Xray', 'b', 'c', 'x'], //     −24
  ['Yankee', 'b', 'c', 'y'], //   −28
]

/**
 * In the Rose Bowl (only on a board with `rose`) a Yale picker keeps Yale, who are out (a dead
 * pick: −4); everyone else has Eastern Michigan (+4).
 */
const entryRow = ([name, gatorPick, sunPick, orangePick]: [string, string, string, string]): BoardEntryRow => ({
  id: `e-${name.toLowerCase()}`,
  entry_name: name,
  tiebreaker: 50,
  picks: ([['gator', gatorPick], ['sun', sunPick], ['orange', orangePick], ['peach', orangePick === '-' ? 'z' : orangePick], ['rose', orangePick === 'y' ? 'y' : 'e']] as const)
    .filter(([, t]) => t !== '-')
    .map(([game_id, team_id]) => ({ game_id, team_id })),
})

function makeBoard(opts: { live?: 'in_progress' | 'final'; syncedAt?: string; spec?: typeof SPEC; rose?: boolean; final?: string[] } = {}): Board {
  return assembleBoard({
    pool: pool({ public_slug: SLUG, season_year: 2026, lock_at: '2026-12-27T17:00:00Z', last_synced_at: opts.syncedAt ?? FRESH }),
    poolName: 'Office Pool',
    games: games(opts.live, { rose: opts.rose, final: opts.final }),
    entries: (opts.spec ?? SPEC).map(entryRow),
  })
}

const renderBoard = (board: Board = makeBoard()) => render(<BowlBoard initial={board} />)

const table = () => screen.getByRole('table')
/** Entry rows in the order shown (group header rows have no cells). */
const bodyRows = () => within(table()).getAllByRole('row').filter(r => within(r).queryAllByRole('cell').length > 0)
const nameOf = (row: HTMLElement) => within(row).getByRole('button').textContent
const cellsOf = (name: string) => within(screen.getByRole('button', { name }).closest('tr')!).getAllByRole('cell')
const place = (name: string) => cellsOf(name)[0].firstElementChild!.textContent
const points = (name: string) => cellsOf(name).at(-1)!.textContent
const chipIn = (cell: HTMLElement) => cell.firstElementChild as HTMLElement

beforeEach(() => {
  localStorage.clear()
  // The board goes by the time: a test that used today's date would start failing on some later day.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  // The board polls its route; no test reaches the network.
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('BowlBoard', () => {
  it('sums up the entries and games under the title', () => {
    renderBoard()
    expect(screen.getByText('25 entries · 1 of 4 games final · 2 live now')).toBeInTheDocument()
  })

  it('says which games were voided and why, on both tabs, and nothing when none were', async () => {
    const board = makeBoard()
    const { unmount } = renderBoard(board)
    expect(screen.queryByText(/was voided/)).not.toBeInTheDocument()
    unmount()
    const voided = (id: string, voidReason: string | null) => (g: Board['games'][number]) => (g.id === id ? { ...g, voided: true, voidReason } : g)
    renderBoard({ ...board, games: board.games.map(voided('gator', 'Lightning, no result')).map(voided('sun', null)) })
    const both = () => {
      expect(screen.getByText('Gator Bowl was voided: it scores 0 for everyone. Reason: Lightning, no result')).toBeVisible()
      expect(screen.getByText('Sun Bowl was voided: it scores 0 for everyone.')).toBeVisible()
    }
    both()
    await userEvent.click(screen.getByRole('tab', { name: 'The full sheet' }))
    both()
  })

  it('opens on the Leaderboard tab, with its note', () => {
    renderBoard()
    expect(screen.getByText('Points count live games as if they ended right now. ▲▼ shows places gained or lost since those games kicked off.')).toBeInTheDocument()
    const tabs = within(screen.getByRole('tablist')).getAllByRole('tab')
    expect(tabs.map(t => t.textContent)).toEqual(['Leaderboard', 'The full sheet'])
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Leaderboard' })).toContainElement(table())
  })

  it('ranks entries and shows total points with a real minus sign', () => {
    renderBoard()
    const names = bodyRows().map(nameOf)
    expect(names).toHaveLength(25)
    expect(names.slice(0, 5)).toEqual(['Alfa', 'Bravo', 'Charlie', 'Delta', 'Echo'])
    expect(names.at(-1)).toBe('Yankee')
    expect(points('Alfa')).toBe('28')
    expect(points('Oscar')).toBe('0')
    expect(points('Yankee')).toBe('−28')
    expect(points('Papa')).toBe('−2')
    expect(points('Yankee')).not.toContain('-')
  })

  it('gives tied entries the same place and skips the next', () => {
    renderBoard()
    expect(place('Alfa')).toBe('1')
    expect(place('Bravo')).toBe('2')
    expect(place('Charlie')).toBe('2')
    expect(place('Delta')).toBe('4')
    expect(place('Yankee')).toBe('25')
  })

  it('shows a chip per live game: green +margin when ahead, pink −margin when behind, crossed out "out" for an eliminated playoff pick', () => {
    renderBoard()
    const heads = within(table()).getAllByRole('columnheader')
    expect(heads).toHaveLength(6)
    expect(heads[0]).toHaveAccessibleName('Place')
    expect(heads[1]).toHaveAccessibleName('Entry')
    expect(heads[2]).toHaveAccessibleName(/Gator Bowl/)
    expect(heads[3]).toHaveAccessibleName(/Sun Bowl/)
    expect(heads[4]).toHaveAccessibleName(/Peach Bowl/)
    expect(heads[5]).toHaveAccessibleName('Points')
    // The next game is the wide column: hidden on a phone.
    expect(heads[4]).toHaveClass('hidden', 'min-[561px]:table-cell')
    expect(heads[2]).not.toHaveClass('hidden')

    const [, , gator, sun, peach] = cellsOf('Delta')
    expect(gator).toHaveTextContent('ALA+20')
    expect(chipIn(gator)).toHaveClass('bg-hl-green')
    expect(sun).toHaveTextContent('DUK+6')
    expect(chipIn(sun)).toHaveClass('bg-hl-green')
    expect(within(peach).getByText('YAL')).toHaveClass('line-through')
    expect(within(peach).getByText('out')).toHaveClass('text-stamp')
    expect(peach).toHaveClass('hidden', 'min-[561px]:table-cell')

    const [, , yGator, ySun] = cellsOf('Yankee')
    expect(yGator).toHaveTextContent('BAY−20')
    expect(chipIn(yGator)).toHaveClass('bg-hl-pink')
    expect(ySun).toHaveTextContent('CAL−6')
    expect(chipIn(ySun)).toHaveClass('bg-hl-pink')

    // A pick still alive in the next game shows the team with no points yet.
    const alfaPeach = cellsOf('Alfa')[4]
    expect(alfaPeach).toHaveTextContent(/^XAV$/)
    expect(within(alfaPeach).getByText('XAV')).not.toHaveClass('line-through')
    // No pick: a dash.
    expect(cellsOf('Oscar')[2]).toHaveTextContent('—')
  })

  it('shows movement only while a game is live', () => {
    renderBoard()
    expect(within(cellsOf('Delta')[0]).getByText('▲14')).toHaveClass('text-ledger')
    expect(cellsOf('Delta')[0]).toHaveTextContent('up 14')
    expect(within(cellsOf('Echo')[0]).getByText('▼4')).toBeInTheDocument()
    expect(within(cellsOf('Alfa')[0]).getByText('–')).toBeInTheDocument()

    cleanup()
    renderBoard(makeBoard({ live: 'final' }))
    expect(screen.getByText('25 entries · 3 of 4 games final · 0 live now')).toBeInTheDocument()
    expect(within(table()).queryByText(/[▲▼–]/)).not.toBeInTheDocument()
    expect(place('Delta')).toBe('4')
  })

  it('focuses a game when its card is tapped and returns with "live now"', async () => {
    const user = userEvent.setup()
    renderBoard()
    const all = screen.getByRole('button', { name: '2 live now' })
    const gatorCard = screen.getByRole('button', { name: /Gator Bowl/ })
    const peachCard = screen.getByRole('button', { name: /Peach Bowl/ })
    expect(all).toHaveAttribute('aria-pressed', 'true')
    expect(gatorCard).toHaveAttribute('aria-pressed', 'false')
    expect(gatorCard).toHaveTextContent('Q3 4:12')
    expect(gatorCard).toHaveTextContent(/BAY.*6.*7.*ALA.*10.*27/)
    expect(peachCard).toHaveTextContent('Next · Sun 7:00 PM')
    expect(screen.queryByRole('region')).not.toBeInTheDocument()

    await user.click(gatorCard)
    expect(gatorCard).toHaveAttribute('aria-pressed', 'true')
    expect(all).toHaveAttribute('aria-pressed', 'false')
    const panel = screen.getByRole('region', { name: 'Gator Bowl' })
    expect(panel).toHaveTextContent('Baylor 7, Alabama 27 · Q3 4:12')
    expect(panel).toHaveTextContent('6 entries have BAY (−20 as it stands) · 10 entries have ALA (+20 as it stands)')
    // The table narrows to the focused game.
    expect(cellsOf('Delta')).toHaveLength(4)
    expect(cellsOf('Delta')[2]).toHaveTextContent('ALA+20')

    await user.click(gatorCard)
    expect(gatorCard).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    expect(cellsOf('Delta')).toHaveLength(6)

    await user.click(peachCard)
    expect(screen.getByRole('region', { name: 'Peach Bowl' })).toHaveTextContent('Kicks off Sun 7:00 PM CT')
    expect(screen.getByRole('region', { name: 'Peach Bowl' })).toHaveTextContent('8 entries have ZAG · 9 entries have XAV')
    await user.click(all)
    expect(all).toHaveAttribute('aria-pressed', 'true')
    expect(peachCard).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('ends a focus when its game leaves the strip (live games and the next two)', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const later = makeBoard({ final: ['gator'] })
    vi.mocked(fetch).mockImplementation(() => Promise.resolve({ ok: true, status: 200, json: async () => ({ board: later }) } as Response))
    renderBoard()
    fireEvent.click(screen.getByRole('button', { name: /Gator Bowl/ }))
    expect(screen.getByRole('region', { name: 'Gator Bowl' })).toBeInTheDocument()
    expect(cellsOf('Delta')).toHaveLength(4)

    // The next poll has the Gator Bowl final, so off the strip: back to every live game.
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(screen.getByText('25 entries · 2 of 4 games final · 1 live now')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Gator Bowl/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '1 live now' })).toHaveAttribute('aria-pressed', 'true')
    const heads = within(table()).getAllByRole('columnheader')
    expect(heads.map(h => h.querySelector('.sr-only')?.textContent)).toEqual(['Place', undefined, 'Sun Bowl', 'Peach Bowl', 'Points'])
  })

  it('drops the live note when nothing is live, and the whole game strip once nothing is left to play', () => {
    renderBoard(makeBoard({ live: 'final' }))
    expect(screen.getByRole('button', { name: '0 live now' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Peach Bowl/ })).toBeInTheDocument()
    expect(screen.queryByText(/Points count live games/)).not.toBeInTheDocument()

    cleanup()
    renderBoard(makeBoard({ live: 'final', final: ['peach'] }))
    expect(screen.getByText('25 entries · 4 of 4 games final · 0 live now')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /live now/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Bowl/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Points count live games/)).not.toBeInTheDocument()
    expect(bodyRows()).toHaveLength(25)
  })

  it('tells your entry where it stands on a focused game', async () => {
    const user = userEvent.setup()
    localStorage.setItem(MINE_KEY, JSON.stringify(['e-delta']))
    renderBoard()
    await user.click(screen.getByRole('button', { name: /Gator Bowl/ }))
    const panel = screen.getByRole('region', { name: 'Gator Bowl' })
    expect(panel).toHaveTextContent('Delta is 4th and has ALA. Of the 3 entries ahead, 0 have BAY. ALA by 10 puts this entry 4th. BAY by 10 drops it to 17th.')
    expect(within(panel).getByText('Delta')).toHaveClass('hl')
  })

  it('filters by search and keeps each true place; says so when nothing matches', async () => {
    const user = userEvent.setup()
    renderBoard()
    const box = screen.getByRole('searchbox', { name: 'Find an entry by name' })
    await user.type(box, 'RA')
    expect(screen.getByText('3 of 25')).toBeInTheDocument()
    expect(bodyRows().map(nameOf)).toEqual(['Bravo', 'Sierra', 'Xray'])
    expect(place('Bravo')).toBe('2')
    expect(place('Sierra')).toBe('19')
    expect(place('Xray')).toBe('24')

    await user.clear(box)
    await user.type(box, 'zzz')
    expect(screen.getByText('No entry matches that name.')).toBeInTheDocument()
    expect(screen.getByText('0 of 25')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    await user.clear(box)
    expect(bodyRows()).toHaveLength(25)
    expect(screen.queryByText(/of 25/)).not.toBeInTheDocument()
  })

  it('marks an entry as yours on tap, pins it under "Your entries", keeps it in the list, and remembers it in bowl-mine:<slug>', async () => {
    const user = userEvent.setup()
    renderBoard()
    expect(screen.queryByText('Your entries')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delta' })).toHaveAttribute('aria-pressed', 'false')

    // A tap anywhere on the row marks it.
    await user.click(cellsOf('Delta')[3])
    const deltas = screen.getAllByRole('button', { name: 'Delta' })
    expect(deltas).toHaveLength(2)
    for (const d of deltas) expect(d).toHaveAttribute('aria-pressed', 'true')
    expect(within(deltas[0]).getByText('Delta')).toHaveClass('hl')
    expect(screen.getByText('Your entries')).toBeInTheDocument()
    expect(screen.getByText('Everyone · 25 entries')).toBeInTheDocument()
    const names = bodyRows().map(nameOf)
    expect(names).toHaveLength(26)
    expect(names.slice(0, 2)).toEqual(['Delta', 'Alfa'])
    expect(localStorage.getItem(MINE_KEY)).toBe(JSON.stringify(['e-delta']))

    // From the keyboard: Enter marks, Space unmarks.
    screen.getByRole('button', { name: 'Echo' }).focus()
    await user.keyboard('{Enter}')
    expect(localStorage.getItem(MINE_KEY)).toBe(JSON.stringify(['e-delta', 'e-echo']))
    expect(bodyRows().map(nameOf).slice(0, 3)).toEqual(['Delta', 'Echo', 'Alfa'])
    screen.getAllByRole('button', { name: 'Echo' })[1].focus()
    await user.keyboard(' ')
    expect(localStorage.getItem(MINE_KEY)).toBe(JSON.stringify(['e-delta']))

    await user.click(screen.getAllByRole('button', { name: 'Delta' })[0])
    expect(screen.queryByText('Your entries')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delta' })).toHaveAttribute('aria-pressed', 'false')
    expect(localStorage.getItem(MINE_KEY)).toBe('[]')
  })

  it('remembers your entries on the next visit and drops the group while searching', async () => {
    const user = userEvent.setup()
    localStorage.setItem(MINE_KEY, JSON.stringify(['e-golf', 'e-alfa']))
    renderBoard()
    expect(bodyRows().map(nameOf).slice(0, 3)).toEqual(['Alfa', 'Golf', 'Alfa']) // rank order in the group
    await user.type(screen.getByRole('searchbox', { name: 'Find an entry by name' }), 'golf')
    expect(screen.queryByText('Your entries')).not.toBeInTheDocument()
    expect(bodyRows().map(nameOf)).toEqual(['Golf'])
  })

  it('ignores a remembered id that is not on the board', () => {
    localStorage.setItem(MINE_KEY, JSON.stringify(['e-ghost']))
    renderBoard()
    expect(screen.queryByText('Your entries')).not.toBeInTheDocument()

    cleanup()
    localStorage.setItem(MINE_KEY, JSON.stringify(['e-ghost', 'e-golf']))
    renderBoard()
    expect(screen.getAllByRole('button', { name: 'Golf' })).toHaveLength(2)
    expect(bodyRows()).toHaveLength(26)

    cleanup()
    localStorage.setItem(MINE_KEY, 'not json')
    renderBoard()
    expect(screen.queryByText('Your entries')).not.toBeInTheDocument()

    cleanup()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError') })
    renderBoard()
    expect(screen.queryByText('Your entries')).not.toBeInTheDocument()
    expect(bodyRows()).toHaveLength(25)
  })

  it('says scores were last updated when the data is stale', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    vi.mocked(fetch).mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    renderBoard(makeBoard({ syncedAt: FRESH }))
    expect(screen.queryByText(/Scores last updated/)).not.toBeInTheDocument()

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(screen.queryByText(/Scores last updated/)).not.toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(screen.getByText('Scores last updated 3:54 PM CT.')).toBeInTheDocument()
    // The last board stays up.
    expect(bodyRows()).toHaveLength(25)
  })

  it('says when scores were last updated once the last sync is over 2 minutes old while a game is in play', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    renderBoard(makeBoard({ syncedAt: OLD }))
    expect(screen.getByText('Scores last updated 3:50 PM CT.')).toBeInTheDocument()

    cleanup()
    renderBoard(makeBoard({ syncedAt: FRESH }))
    expect(screen.queryByText(/Scores last updated/)).not.toBeInTheDocument()

    // Nothing in play (the Peach Bowl is three hours off): an old sync is not news.
    cleanup()
    renderBoard(makeBoard({ syncedAt: OLD, live: 'final' }))
    expect(screen.queryByText(/Scores last updated/)).not.toBeInTheDocument()
  })

  it('renders a 60-character entry name without losing the points cell', () => {
    const LONG = 'Abcdefghij'.repeat(6)
    expect(LONG).toHaveLength(60)
    renderBoard(makeBoard({ spec: [...SPEC, [LONG, 'a', 'd', 'x']] }))
    const button = screen.getByRole('button', { name: LONG })
    expect(within(button).getByText(LONG)).toHaveClass('line-clamp-2', '[overflow-wrap:anywhere]')
    expect(points(LONG)).toBe('28')
    expect(table()).toHaveClass('w-full', 'table-fixed')
  })

  it('says nobody entered when there are no entries', () => {
    renderBoard(makeBoard({ spec: [] }))
    expect(screen.getByText('No entries were in when picks locked.')).toBeInTheDocument()
    expect(screen.getByText('0 entries · 1 of 4 games final · 2 live now')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })

  it('keeps each group heading row to the columns on screen, so the header row reaches the right edge on a phone', () => {
    localStorage.setItem(MINE_KEY, JSON.stringify(['e-delta']))
    renderBoard()
    for (const label of ['Your entries', 'Everyone · 25 entries']) {
      const heading = screen.getByText(label).closest('th')!
      expect(heading).toHaveAttribute('colspan', '2') // place and entry
      // Then one empty cell per game column, hidden exactly when that column is, and one under the points.
      const rest = [...heading.closest('tr')!.cells].slice(1)
      expect(rest).toHaveLength(4)
      expect(rest[0]).not.toHaveClass('hidden')
      expect(rest[1]).not.toHaveClass('hidden')
      expect(rest[2]).toHaveClass('hidden', 'min-[561px]:table-cell') // the next game, as its column
      expect(rest[3]).not.toHaveClass('hidden')
      for (const cell of rest) {
        expect(cell).toHaveAttribute('aria-hidden', 'true')
        expect(cell).toBeEmptyDOMElement()
      }
    }
  })
})

describe('BowlBoard with three live games (a phone stacks the chips under the name)', () => {
  /** Hides a game column under 561px while the chips stack. */
  const STACKED_AWAY = 'max-[561px]:hidden'
  const renderThree = () => renderBoard(makeBoard({ rose: true }))
  /** The chip line under an entry's name: in the DOM only while the chips stack. */
  const stackedLine = (name: string) => within(cellsOf(name)[1]).queryByRole('list')

  it('puts one compact chip per live game the entry picked under the name, in kickoff order, only under 561px', () => {
    renderThree()
    const line = stackedLine('Alfa')!
    expect(line).toHaveClass('min-[561px]:hidden')
    const chips = within(line).getAllByRole('listitem')
    expect(chips.map(c => c.textContent)).toEqual(['Gator Bowl: ALA+20', 'Sun Bowl: DUK+6', 'Rose Bowl: EMU+4'])
    // With no column header above it, each chip names its game for screen readers.
    expect(within(chips[0]).getByText('Gator Bowl:')).toHaveClass('sr-only')
    // The column chip's tone, in a compact form about 28px tall.
    expect(chipIn(chips[0])).toHaveClass('bg-hl-green', 'h-7')
    // The name is still the row's button, and place and points share its line.
    expect(screen.getByRole('button', { name: 'Alfa' })).toBeInTheDocument()
    expect(points('Alfa')).toBe('32')
    expect(cellsOf('Alfa')[0]).toHaveClass('max-[561px]:align-top')
    expect(cellsOf('Alfa').at(-1)).toHaveClass('max-[561px]:align-top')
  })

  it('crosses out a dead pick and keeps its points, as the column chip does', () => {
    renderThree()
    const rose = within(stackedLine('Delta')!).getAllByRole('listitem')[2]
    expect(rose).toHaveTextContent('Rose Bowl: YAL−4')
    expect(within(rose).getByText('YAL')).toHaveClass('line-through')
    expect(chipIn(rose)).toHaveClass('bg-hl-pink')
  })

  it('leaves out a game the entry has no pick on', () => {
    renderThree()
    const chips = within(stackedLine('Kilo')!).getAllByRole('listitem')
    expect(chips.map(c => c.textContent)).toEqual(['Sun Bowl: DUK+6', 'Rose Bowl: EMU+4'])
  })

  it('hides the game columns under 561px and keeps them, chips and all, from 561px', () => {
    renderThree()
    const heads = within(table()).getAllByRole('columnheader')
    expect(heads).toHaveLength(7)
    expect(heads[4]).toHaveAccessibleName(/Rose Bowl/)
    for (const h of heads.slice(2, 5)) expect(h).toHaveClass(STACKED_AWAY)
    // The next game is still the wide column.
    expect(heads[5]).toHaveAccessibleName(/Peach Bowl/)
    expect(heads[5]).toHaveClass('hidden', 'min-[561px]:table-cell')
    for (const h of [heads[0], heads[1], heads[6]]) expect(h).not.toHaveClass(STACKED_AWAY)

    const cells = cellsOf('Alfa')
    expect(cells).toHaveLength(7)
    for (const c of cells.slice(2, 5)) expect(c).toHaveClass(STACKED_AWAY)
    expect(cells[2]).toHaveTextContent(/^ALA\+20$/)
    expect(cells[4]).toHaveTextContent(/^EMU\+4$/)
    expect(cells[5]).toHaveClass('hidden', 'min-[561px]:table-cell')
    for (const c of [cells[0], cells[1], cells[6]]) expect(c).not.toHaveClass(STACKED_AWAY)
  })

  it('keeps each group heading row to the columns on screen in the stacked layout too', () => {
    localStorage.setItem(MINE_KEY, JSON.stringify(['e-delta']))
    renderThree()
    const heading = screen.getByText('Your entries').closest('th')!
    expect(heading).toHaveAttribute('colspan', '2')
    const rest = [...heading.closest('tr')!.cells].slice(1)
    expect(rest).toHaveLength(5)
    for (const c of rest.slice(0, 3)) expect(c).toHaveClass(STACKED_AWAY)
    expect(rest[3]).toHaveClass('hidden', 'min-[561px]:table-cell')
    expect(rest[4]).not.toHaveClass('hidden')
    expect(rest[4]).not.toHaveClass(STACKED_AWAY)
  })

  it('does not stack with two live games, or with one game in focus', async () => {
    renderBoard()
    expect(stackedLine('Alfa')).not.toBeInTheDocument()
    for (const h of within(table()).getAllByRole('columnheader')) expect(h).not.toHaveClass(STACKED_AWAY)
    for (const c of cellsOf('Alfa')) expect(c).not.toHaveClass(STACKED_AWAY)

    cleanup()
    const user = userEvent.setup()
    renderThree()
    await user.click(screen.getByRole('button', { name: /Gator Bowl/ }))
    expect(stackedLine('Alfa')).not.toBeInTheDocument()
    expect(cellsOf('Alfa')).toHaveLength(4)
    for (const c of cellsOf('Alfa')) expect(c).not.toHaveClass(STACKED_AWAY)
  })
})

describe('BowlBoard: the final result', () => {
  const NAME60 = 'Abcdefghij'.repeat(6)
  /** A bowl and the championship (a wins 30-20, margin 10; both ended 50 points), each given a pick by the entry. */
  function finished(entries: Array<[string, number, string]>, over: { champ?: 'final' | 'in_progress' } = {}): Board {
    return assembleBoard({
      pool: pool({ public_slug: SLUG, season_year: 2026, lock_at: '2026-12-27T17:00:00Z', last_synced_at: FRESH }),
      poolName: 'Office Pool',
      games: [
        game({ id: 'bowl', name: 'Gator Bowl', status: 'final', home_team: T.a as never, away_team: T.b as never, home_score: 30, away_score: 20, kickoff_at: '2026-12-27T20:00:00Z' }),
        game({ id: 'title', name: 'National Championship', round: 'final', bracket_slot: 'F', status: over.champ ?? 'final', home_team: T.a as never, away_team: T.b as never, home_score: 30, away_score: 20, kickoff_at: '2026-12-28T20:00:00Z' }),
      ],
      entries: entries.map(([name, tiebreaker, pick]) => ({
        id: `e-${name}`, entry_name: name, tiebreaker,
        picks: [{ game_id: 'bowl', team_id: pick }, { game_id: 'title', team_id: pick }],
      })),
    })
  }
  const region = () => screen.getByRole('region', { name: 'Final result' })

  it('shows no result while a game is still to play', () => {
    renderBoard(finished([['Pat', 50, 'a']], { champ: 'in_progress' }))
    expect(screen.queryByRole('region', { name: 'Final result' })).not.toBeInTheDocument()
  })

  it('shows "Winner: <name> · <points> points" in a region labelled "Final result" once every game is final', () => {
    renderBoard(finished([['Pat', 50, 'a'], ['Sam', 50, 'b']]))
    expect(within(region()).getByText('Winner: Pat · 20 points')).toBeInTheDocument()
    expect(within(region()).queryByText(/tiebreaker/)).not.toBeInTheDocument()
  })

  it('adds the tiebreaker sentence when the tiebreaker decided it', () => {
    renderBoard(finished([['Near', 48, 'a'], ['Far', 10, 'a']]))
    expect(within(region()).getByText('Winner: Near · 20 points')).toBeInTheDocument()
    expect(within(region()).getByText('On the tiebreaker: guessed 48, the game had 50.')).toBeInTheDocument()
  })

  it('names every winner when entries are level on points and on the tiebreaker', () => {
    renderBoard(finished([['Pat', 50, 'a'], ['Sam', 50, 'a'], ['Kim', 50, 'b']]))
    expect(within(region()).getByText('Winners: Pat and Sam · 20 points')).toBeInTheDocument()
  })

  it('shows no result when the pool is over with no entries', () => {
    renderBoard(finished([]))
    expect(screen.queryByRole('region', { name: 'Final result' })).not.toBeInTheDocument()
  })

  it('wraps long names inside the banner instead of widening the page', () => {
    renderBoard(finished([[NAME60, 50, 'a']]))
    const headline = within(region()).getByText(`Winner: ${NAME60} · 20 points`)
    expect(headline).toHaveClass('[overflow-wrap:anywhere]')
    expect(region().className).not.toMatch(/\bw-\[|\bmin-w-\[/)
  })

  it('appears without a reload when the last game goes final', async () => {
    vi.useFakeTimers()
    const live = finished([['Pat', 50, 'a']], { champ: 'in_progress' })
    const done = finished([['Pat', 50, 'a']])
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ board: done }), { status: 200, headers: { 'content-type': 'application/json' } })))
    render(<BowlBoard initial={live} />)
    expect(screen.queryByRole('region', { name: 'Final result' })).not.toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(31_000) })
    expect(screen.getByRole('region', { name: 'Final result' })).toBeInTheDocument()
  })
})
