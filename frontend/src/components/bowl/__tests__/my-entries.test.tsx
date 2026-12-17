import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { buildSheet } from '@/lib/bowl/entry-rules'
import type { SlotPicks } from '@/lib/bowl/bracket'
import { labelPicks } from '@/lib/bowl/submit-view'
import type { EntrantView } from '@/lib/bowl/server'
import { SUBMIT_TIMEOUT_MS } from '@/lib/bowl/submit-view'
import { pool25, rows2025 } from '@/lib/bowl/__tests__/helpers'
import { MyEntries } from '../my-entries'
import { MarkMine } from '../board/mark-mine'

const mockRefresh = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: mockRefresh }),
}))

const sheet = buildSheet(pool25, 'Bowl Buster', rows2025, 0)
const s = sheet.seeds
const bracket: SlotPicks = {
  R1A: s[8].id, R1B: s[7].id, R1C: s[6].id, R1D: s[5].id,
  QFA: s[1].id, QFB: s[2].id, QFC: s[3].id, QFD: s[4].id,
  SFA: s[1].id, SFB: s[2].id, F: s[1].id,
}
const listed = labelPicks(sheet, { bowlPicks: Object.fromEntries(sheet.bowls.map(g => [g.id, g.away!.id])), bracket }, 'America/New_York')
const TOTAL = sheet.bowls.length + 11

const entry = (id: string, entryName: string): EntrantView['entries'][number] => ({
  id, entryName, tiebreaker: 52, submittedAt: '2026-12-06T10:00:00.000Z', ...listed,
  saved: { bowlPicks: {}, bracket: {} }, needsPick: [],
})
const entries = [entry('ey-1', 'Pat One'), entry('ey-2', 'Pat Two')]
const base = { slug: sheet.slug, token: 'tok-secret', version: sheet.version, lockAt: '2026-12-12T17:00:00Z', beforeLock: true, allowEdits: false }

describe('MyEntries: Edit picks', () => {
  const edit = (props: Partial<typeof base>) => {
    render(<MyEntries {...base} {...props} entries={entries} />)
    return screen.queryAllByRole('link', { name: 'Edit picks' })
  }

  it('links each entry to its edit page under the same token when edits are allowed before the lock', () => {
    const links = edit({ allowEdits: true })
    expect(links.map(l => l.getAttribute('href'))).toEqual([
      `/bowls/${sheet.slug}/e/tok-secret/edit/ey-1`,
      `/bowls/${sheet.slug}/e/tok-secret/edit/ey-2`,
    ])
    expect(links[0]).toHaveClass('h-11')
  })

  it('is absent when edits are off', () => {
    expect(edit({ allowEdits: false })).toHaveLength(0)
  })

  it('is absent once the lock has passed', () => {
    expect(edit({ allowEdits: true, beforeLock: false })).toHaveLength(0)
  })
})

describe('MyEntries', () => {
  it('shows each entry with its name, champion and tiebreaker', () => {
    render(<MyEntries {...base} entries={entries} />)
    const one = screen.getByRole('article', { name: 'Pat One' })
    expect(within(one).getByText(/Champion pick:/)).toHaveTextContent('Champion pick: Indiana. Tiebreaker: 52 total points.')
    expect(screen.getByRole('article', { name: 'Pat Two' })).toBeInTheDocument()
  })

  it('lists the picks the way the done screen does', () => {
    render(<MyEntries {...base} entries={[entries[0]]} />)
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(TOTAL)
    expect(items[0]).toHaveTextContent(`${listed.picks[0].game}${listed.picks[0].team}`)
    expect(items[0].parentElement).toHaveClass('[columns:16rem_3]', 'gap-x-6')
    for (const li of items) expect(li).toHaveClass('break-inside-avoid')
  })

  it('folds the pick list behind a button on phones and always shows it from md up', () => {
    render(<MyEntries {...base} entries={[entries[0]]} />)
    const button = screen.getByRole('button', { name: `Show all ${TOTAL} picks` })
    const list = document.getElementById(button.getAttribute('aria-controls')!)!
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveClass('md:hidden', 'h-11') // 44px on phones
    expect(list).toHaveClass('hidden', 'md:block')

    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(button).toHaveAccessibleName('Hide picks')
    expect(list).not.toHaveClass('hidden')

    fireEvent.click(button)
    expect(list).toHaveClass('hidden', 'md:block')
  })

  it('renders folded on the server and hydrates without a mismatch', async () => {
    const html = renderToString(<MyEntries {...base} entries={entries} />)
    const container = document.createElement('div')
    container.innerHTML = html
    document.body.appendChild(container)
    const onRecoverableError = vi.fn()
    let root: ReturnType<typeof hydrateRoot> | undefined
    await act(async () => {
      root = hydrateRoot(container, <MyEntries {...base} entries={entries} />, { onRecoverableError })
    })
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(container.querySelectorAll('[aria-expanded="false"]')).toHaveLength(2)
    act(() => root!.unmount())
    container.remove()
  })

  it('says so plainly when there are no entries', () => {
    render(<MyEntries {...base} entries={[]} />)
    expect(screen.getByText("You don't have any entries in this pool.")).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('shows no pick list or champion when an entry has no picks to list', () => {
    render(<MyEntries {...base} entries={[{ ...entries[0], picks: [], champion: '' }]} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(screen.getByText(/Tiebreaker:/)).toHaveTextContent('Tiebreaker: 52 total points.')
    expect(screen.queryByText(/Champion pick/)).not.toBeInTheDocument()
  })
})

describe('MyEntries: a game the entry owes', () => {
  const [g1, g2] = sheet.bowls
  const owing = (games = [g1]) => [{ ...entries[0], needsPick: games }, entries[1]]
  const reply = (status: number, body: unknown) => ({ status, json: async () => body }) as Response
  const press = (name: RegExp | string) => screen.getByRole('button', { name })

  beforeEach(() => {
    mockRefresh.mockReset()
    globalThis.fetch = vi.fn().mockResolvedValue(reply(200, { ok: true }))
  })
  afterEach(() => { vi.useRealTimers() })

  it('shows the stamp, the line and both teams for an owed game, and nothing for an entry that owes none', () => {
    render(<MyEntries {...base} entries={owing()} />)
    const one = screen.getByRole('article', { name: 'Pat One' })
    expect(within(one).getByText('Needs a pick')).toBeInTheDocument()
    expect(within(one).getByText(/^This entry has no pick for 1 game/)).toHaveTextContent('This entry has no pick for 1 game. Pick before Sat, Dec 12 at 11:00 AM CT.')
    expect(within(one).getByRole('button', { name: new RegExp(g1.away!.name) })).toBeInTheDocument()
    expect(within(one).getByRole('button', { name: new RegExp(g1.home!.name) })).toBeInTheDocument()
    const two = screen.getByRole('article', { name: 'Pat Two' })
    expect(within(two).queryByText('Needs a pick')).not.toBeInTheDocument()
    expect(within(two).queryByText(/has no pick for/)).not.toBeInTheDocument()
  })

  it('says N games, and the page line counts the entries that owe', () => {
    render(<MyEntries {...base} entries={owing([g1, g2])} />)
    expect(screen.getByText(/This entry has no pick for 2 games\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save picks' })).toBeDisabled()
  })

  it('renders nothing of it after the lock', () => {
    render(<MyEntries {...base} beforeLock={false} entries={owing()} />)
    expect(screen.queryByText('Needs a pick')).not.toBeInTheDocument()
    expect(screen.queryByText(/has no pick for/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Save pick/ })).not.toBeInTheDocument()
  })

  it('keeps Save pick disabled until a team is pressed, then posts once with the pick', async () => {
    let release: (r: Response) => void = () => {}
    vi.mocked(globalThis.fetch).mockReturnValue(new Promise<Response>(r => { release = r }))
    render(<MyEntries {...base} entries={owing()} />)
    expect(press('Save pick')).toBeDisabled()
    fireEvent.click(press(new RegExp(g1.home!.name)))
    expect(press('Save pick')).toBeEnabled()
    await act(async () => { fireEvent.click(press('Save pick')) })
    await act(async () => { fireEvent.click(press('Save pick')) })
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(url).toBe('/api/bowl/entry')
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      slug: base.slug, token: 'tok-secret', entryId: 'ey-1', action: 'repick',
      picks: { [g1.id]: g1.home!.id }, version: sheet.version,
    })
    await act(async () => { release(reply(200, { ok: true })) })
  })

  it('keeps a pick made on another game while a save is on its way', async () => {
    let release: (r: Response) => void = () => {}
    vi.mocked(globalThis.fetch).mockReturnValueOnce(new Promise<Response>(r => { release = r }))
    render(<MyEntries {...base} entries={owing([g1, g2])} />)
    fireEvent.click(press(new RegExp(g1.home!.name)))
    await act(async () => { fireEvent.click(press('Save picks')) })
    // The first save has not come back yet; the person goes on to the second game.
    fireEvent.click(press(new RegExp(g2.home!.name)))
    await act(async () => { release(reply(200, { ok: true })) })
    expect(press(new RegExp(g2.home!.name))).toHaveAttribute('aria-pressed', 'true')
    expect(press(new RegExp(g1.home!.name))).toHaveAttribute('aria-pressed', 'false') // saved: no longer held here

    vi.mocked(globalThis.fetch).mockResolvedValueOnce(reply(200, { ok: true }))
    await act(async () => { fireEvent.click(press('Save picks')) })
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[1]
    expect(JSON.parse((init as RequestInit).body as string).picks).toEqual({ [g2.id]: g2.home!.id })
  })

  it('refreshes the page after a saved pick', async () => {
    render(<MyEntries {...base} entries={owing()} />)
    fireEvent.click(press(new RegExp(g1.away!.name)))
    await act(async () => { fireEvent.click(press('Save pick')) })
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it('shows a stale-sheet message with a Reload button that refreshes', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(reply(400, { errors: [{ code: 'stale_sheet', message: 'The sheet changed.' }] }))
    render(<MyEntries {...base} entries={owing()} />)
    fireEvent.click(press(new RegExp(g1.away!.name)))
    await act(async () => { fireEvent.click(press('Save pick')) })
    expect(screen.getByText('The sheet changed.')).toBeInTheDocument()
    expect(mockRefresh).not.toHaveBeenCalled()
    fireEvent.click(press('Reload'))
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it('shows the not-needed refusal', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(reply(409, { code: 'not_needed', message: 'That game already has your pick.' }))
    render(<MyEntries {...base} entries={owing()} />)
    fireEvent.click(press(new RegExp(g1.away!.name)))
    await act(async () => { fireEvent.click(press('Save pick')) })
    expect(screen.getByText('That game already has your pick.')).toBeInTheDocument()
  })

  it('shows the first error of an invalid reply', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(reply(400, { errors: [{ code: 'bad_team', message: 'That team is not playing.' }] }))
    render(<MyEntries {...base} entries={owing()} />)
    fireEvent.click(press(new RegExp(g1.away!.name)))
    await act(async () => { fireEvent.click(press('Save pick')) })
    expect(screen.getByText('That team is not playing.')).toBeInTheDocument()
  })

  it('shows the failure message when no reply comes in time, and lets the person try again', async () => {
    vi.useFakeTimers()
    vi.mocked(globalThis.fetch).mockImplementation((_u, init) => new Promise((_r, reject) => {
      ;(init as RequestInit).signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    }))
    render(<MyEntries {...base} entries={owing()} />)
    fireEvent.click(press(new RegExp(g1.away!.name)))
    await act(async () => { fireEvent.click(press('Save pick')) })
    await act(async () => { await vi.advanceTimersByTimeAsync(SUBMIT_TIMEOUT_MS) })
    expect(screen.getByText("Couldn't submit. Check your connection and try again.")).toBeInTheDocument()
    expect(press('Save pick')).toBeEnabled()
  })

  it('after saving one of two owed games, the next save carries only the game still owed', async () => {
    const { rerender } = render(<MyEntries {...base} entries={owing([g1, g2])} />)
    fireEvent.click(press(new RegExp(g1.away!.name)))
    await act(async () => { fireEvent.click(press('Save picks')) })
    expect(mockRefresh).toHaveBeenCalledTimes(1)
    // The refresh lands: the entry now owes only g2, and the form is still mounted.
    rerender(<MyEntries {...base} entries={owing([g2])} />)
    expect(press('Save pick')).toBeDisabled()
    fireEvent.click(press(new RegExp(g2.home!.name)))
    await act(async () => { fireEvent.click(press('Save pick')) })
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[1]
    expect(JSON.parse((init as RequestInit).body as string).picks).toEqual({ [g2.id]: g2.home!.id })
  })

  it('after Reload drops a game, the stale notice goes and the request carries only the games still listed', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(reply(400, { errors: [{ code: 'stale_sheet', message: 'The games changed.' }] }))
    const { rerender } = render(<MyEntries {...base} entries={owing([g1, g2])} />)
    fireEvent.click(press(new RegExp(g1.away!.name)))
    fireEvent.click(press(new RegExp(g2.away!.name)))
    await act(async () => { fireEvent.click(press('Save picks')) })
    expect(screen.getByText('The games changed.')).toBeInTheDocument()
    fireEvent.click(press('Reload'))
    // The reloaded sheet has a new version and no longer lists g1 (it was dropped).
    rerender(<MyEntries {...base} version="v-after" entries={owing([g2])} />)
    expect(screen.queryByText('The games changed.')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument()
    await act(async () => { fireEvent.click(press('Save pick')) })
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[1]
    expect(JSON.parse((init as RequestInit).body as string)).toMatchObject({ picks: { [g2.id]: g2.away!.id }, version: 'v-after' })
  })

  it('links to the first entry that owes a pick from the top of the page', () => {
    // The page's line is rendered by MyEntries' caller; the entry carries the anchor.
    render(<MyEntries {...base} entries={owing()} />)
    expect(screen.getByRole('article', { name: 'Pat One' })).toHaveAttribute('id', 'entry-card-ey-1')
  })
})

describe('MyEntries: after the lock', () => {
  const locked = { ...base, beforeLock: false, allowEdits: true }
  const standings = { 'ey-1': { rank: 3, total: 42, of: 116, won: false }, 'ey-2': { rank: 40, total: -18, of: 116, won: false } }

  it('shows place, field size and points on each entry, with a real minus sign', () => {
    render(<MyEntries {...locked} entries={entries} standings={standings} />)
    expect(within(screen.getByRole('article', { name: 'Pat One' })).getByText('3rd of 116 · 42 points')).toBeInTheDocument()
    expect(within(screen.getByRole('article', { name: 'Pat Two' })).getByText('40th of 116 · \u221218 points')).toBeInTheDocument()
  })

  it('adds " \u00b7 Winner" to the standing line of an entry that won, and not to the others', () => {
    render(<MyEntries {...locked} entries={entries} standings={{ 'ey-1': { rank: 1, total: 42, of: 116, won: true }, 'ey-2': standings['ey-2'] }} />)
    expect(within(screen.getByRole('article', { name: 'Pat One' })).getByText('1st of 116 \u00b7 42 points \u00b7 Winner')).toBeInTheDocument()
    expect(within(screen.getByRole('article', { name: 'Pat Two' })).queryByText(/Winner/)).not.toBeInTheDocument()
  })

  it('shows no standing for an entry the board does not list', () => {
    render(<MyEntries {...locked} entries={entries} standings={{ 'ey-1': standings['ey-1'] }} />)
    expect(within(screen.getByRole('article', { name: 'Pat Two' })).queryByText(/ of 116/)).not.toBeInTheDocument()
  })

  it('shows no standing when none was passed, and nothing changes before the lock', () => {
    render(<MyEntries {...base} entries={entries} standings={standings} />)
    expect(screen.queryByText(/of 116/)).not.toBeInTheDocument()
  })

  it('shows no edit or add control', () => {
    render(<MyEntries {...locked} entries={entries} standings={standings} />)
    expect(screen.queryByRole('link', { name: 'Edit picks' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Add another entry/ })).not.toBeInTheDocument()
  })
})

describe('MarkMine', () => {
  const key = `bowl-mine:${sheet.slug}`
  beforeEach(() => window.localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('adds the ids to bowl-mine:<slug> and keeps ids already there', () => {
    window.localStorage.setItem(key, JSON.stringify(['old-1', 'ey-1']))
    render(<MarkMine slug={sheet.slug} entryIds={['ey-1', 'ey-2']} />)
    expect(JSON.parse(window.localStorage.getItem(key)!)).toEqual(['old-1', 'ey-1', 'ey-2'])
  })

  it('starts the list when nothing is stored', () => {
    render(<MarkMine slug={sheet.slug} entryIds={['ey-1']} />)
    expect(JSON.parse(window.localStorage.getItem(key)!)).toEqual(['ey-1'])
  })

  it('does nothing when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(() => render(<MarkMine slug={sheet.slug} entryIds={['ey-1']} />)).not.toThrow()
  })
})
