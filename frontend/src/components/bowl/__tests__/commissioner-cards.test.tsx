import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { pool25, rows2025, rowsPlaceholders } from '@/lib/bowl/__tests__/helpers'
import { toast } from 'sonner'
import { BowlGamesCard } from '../bowl-games-card'
import { BowlEntrantsCard } from '../bowl-entrants-card'
import { BowlSettingsCard } from '../bowl-settings-card'
import type { BowlGameRow } from '@/lib/bowl/sync'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const LOCKED_REASON = 'The pool is locked. Void the game instead.'

describe('BowlGamesCard: the Include boxes', () => {
  const boxes = () => screen.getAllByRole('checkbox')
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-08T12:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })

  it('are live, with no reason shown, while entries are closed and there are none', () => {
    render(<BowlGamesCard bowlPool={{ ...pool25, entries_open: false }} games={rows2025} entryCount={0} />)
    expect(boxes().length).toBeGreaterThan(0)
    for (const b of boxes()) expect(b).toBeEnabled()
    expect(screen.queryByText(LOCKED_REASON)).not.toBeInTheDocument()
  })

  it('stay live with entries in and entries open: a drop is allowed', () => {
    render(<BowlGamesCard bowlPool={{ ...pool25, entries_open: true }} games={rows2025} entryCount={116} />)
    for (const b of boxes()) expect(b).toBeEnabled()
    expect(screen.queryByText(LOCKED_REASON)).not.toBeInTheDocument()
  })

  it('are disabled after the lock, with the reason shown like the lock reason is today', () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    render(<BowlGamesCard bowlPool={pool25} games={rows2025} entryCount={2} />)
    for (const b of boxes()) expect(b).toBeDisabled()
    expect(screen.getByText(LOCKED_REASON)).toHaveClass('text-ink-muted')
    expect(boxes()[0].closest('label')).toHaveAttribute('title', LOCKED_REASON)
  })

  it('disable only the dropped bowl that cannot be added, with its reason in the title', () => {
    const bowl = rows2025.find(r => r.round === 'bowl')!
    const tbd = { ...bowl, included: false, away_team: null, kickoff_at: '2026-12-20T17:00:00Z' }
    const games = rows2025.map(r => (r.id === bowl.id ? tbd : r))
    render(<BowlGamesCard bowlPool={{ ...pool25, entries_open: true }} games={games} entryCount={3} />)
    const box = screen.getAllByRole('checkbox', { name: `Include ${bowl.name}` })[0]
    expect(box).toBeDisabled()
    expect(box.closest('label')).toHaveAttribute('title', "That game doesn't have both teams yet.")
    expect(boxes().filter(b => b.hasAttribute('disabled') || b.getAttribute('aria-disabled') === 'true').length).toBeLessThan(boxes().length)
  })
})

const team = (id: string, name: string) => ({ id, abbr: id.toUpperCase(), name, rank: null, logo: null })
const MIAMI = team('mi', 'Miami')
const IOWA_ST = team('ia', 'Iowa State')
const OLD = team('ol', 'Old Away')

const firstBowl = () => rows2025.find(r => r.round === 'bowl')!
const withBowl = (over: Partial<BowlGameRow>): [BowlGameRow, BowlGameRow[]] => {
  const g = { ...firstBowl(), away_team: OLD, home_team: IOWA_ST, kickoff_at: '2026-12-20T17:00:00Z', ...over } as BowlGameRow
  return [g, rows2025.map(r => (r.id === g.id ? g : r))]
}
const swap = (away: unknown, home: unknown) => ({ kind: 'team_change', away_team: away, home_team: home, detected_at: '2026-12-07T00:00:00Z' }) as never
const CANCELED = { kind: 'canceled', detected_at: '2026-12-07T00:00:00Z' } as never

function mockFetch(reply: { ok: boolean; body: unknown } = { ok: true, body: {} }) {
  const fn = vi.fn(async () => ({ ok: reply.ok, json: async () => reply.body }))
  vi.stubGlobal('fetch', fn)
  return fn
}
const lastBody = (fn: ReturnType<typeof mockFetch>) => JSON.parse((fn.mock.calls.at(-1) as unknown as [string, { body: string }])[1].body)
const dialog = () => screen.getByRole('alertdialog')
const closed = () => waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())

describe('BowlGamesCard: held changes, the Include dialogs and voids', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-08T12:00:00Z')) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('shows a held team change and confirms it with what was seen, naming who leaves and who stays', async () => {
    const fetchMock = mockFetch()
    const [g, games] = withBowl({ pending_change: swap(MIAMI, IOWA_ST) })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={5} />)
    expect(screen.getAllByText('ESPN now lists Miami vs Iowa State.').length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Use these teams' })[0])
    expect(within(dialog()).getByText(/Picks on Old Away are cleared, and those entries will owe a new pick\. Picks on Iowa State stay\./)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Use these teams' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toEqual({
      bowlPoolId: pool25.id, action: 'confirm_change', gameId: g.id, seen: { kind: 'team_change', home: 'ia', away: 'mi' },
    })
    await closed()
  })

  it('says the sheet will show the new teams when there are no entries', () => {
    const [, games] = withBowl({ pending_change: swap(MIAMI, IOWA_ST) })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Use these teams' })[0])
    expect(within(dialog()).getByText('The sheet will show the new teams.')).toBeInTheDocument()
  })

  it('offers Void this game after the lock, with the voided consequence', async () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    const fetchMock = mockFetch()
    const [g, games] = withBowl({ pending_change: swap(MIAMI, IOWA_ST) })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={5} />)
    expect(screen.queryByRole('button', { name: 'Use these teams' })).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Void this game' })[0])
    expect(within(dialog()).getByText('The game is voided: it scores 0 for everyone.')).toBeInTheDocument()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Void this game' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toMatchObject({ action: 'confirm_change', gameId: g.id, seen: { kind: 'team_change', home: 'ia', away: 'mi' } })
    await closed()
  })

  it('after the lock, a bowl with a held change has Void this game and no plain Void', () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    const [g, games] = withBowl({ pending_change: swap(MIAMI, IOWA_ST) })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={5} />)
    expect(screen.getAllByRole('button', { name: 'Void this game' })).toHaveLength(2) // table + phone list
    const others = rows2025.filter(r => r.round === 'bowl' && !r.voided && r.id !== g.id)
    expect(screen.getAllByRole('button', { name: 'Void' })).toHaveLength(others.length * 2)
  })

  it('offers Drop this game for a held cancellation, and posts the canceled seen', async () => {
    const fetchMock = mockFetch()
    const [g, games] = withBowl({ pending_change: CANCELED })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={5} />)
    expect(screen.getAllByText('ESPN lists this game as canceled.').length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Drop this game' })[0])
    expect(within(dialog()).getByText("The game comes off the sheet and everyone's pick for it is deleted. This can't be undone.")).toBeInTheDocument()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Drop this game' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toMatchObject({ action: 'confirm_change', gameId: g.id, seen: { kind: 'canceled' } })
    await closed()
  })

  it('shows a 409 reply in the row', async () => {
    mockFetch({ ok: false, body: { error: 'This changed again. Look at it and confirm again.' } })
    const [, games] = withBowl({ pending_change: CANCELED })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={5} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Drop this game' })[0])
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Drop this game' }))
    expect((await screen.findAllByText('This changed again. Look at it and confirm again.')).length).toBeGreaterThan(0)
  })

  it('has no button for a swap to a team ESPN has not named, and says why', () => {
    const [, games] = withBowl({ pending_change: swap(MIAMI, null) })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={5} />)
    expect(screen.getAllByText('ESPN now lists Miami vs TBD.').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Use these teams' })).not.toBeInTheDocument()
    expect(screen.getAllByText("ESPN hasn't named both teams yet. Wait for them, or drop the game.").length).toBeGreaterThan(0)
  })

  it('uses the playoff wording: new teams without a pick count, and no button for a cancellation', () => {
    const slot = rows2025.find(r => r.round !== 'bowl')!
    const swapped = { ...slot, pending_change: swap(MIAMI, IOWA_ST) }
    const { unmount } = render(<BowlGamesCard bowlPool={pool25} games={rows2025.map(r => (r.id === slot.id ? swapped : r))} entryCount={5} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Use these teams' })[0])
    expect(within(dialog()).getByText('The sheet will show the new teams.')).toBeInTheDocument()
    unmount()
    const canceled = { ...slot, pending_change: CANCELED }
    render(<BowlGamesCard bowlPool={pool25} games={rows2025.map(r => (r.id === slot.id ? canceled : r))} entryCount={5} />)
    expect(screen.getAllByText('ESPN lists this game as canceled.').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Drop this game' })).not.toBeInTheDocument()
    expect(screen.getAllByText("A playoff game can't be dropped.").length).toBeGreaterThan(0)
  })

  it('asks before adding a dropped bowl back when entries are in, and posts only once confirmed', async () => {
    const fetchMock = mockFetch()
    const [g, games] = withBowl({ included: false })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={116} />)
    fireEvent.click(screen.getAllByRole('checkbox', { name: `Include ${g.name}` })[0])
    expect(within(dialog()).getByText(`All 116 entries will owe a pick for ${g.name}. You can email them from the Entries card.`)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add game' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toEqual({ bowlPoolId: pool25.id, action: 'set_included', gameId: g.id, included: true })
    await closed()
  })

  it('says "The 1 entry" when a single entry will owe the pick', () => {
    const [g, games] = withBowl({ included: false })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={1} />)
    fireEvent.click(screen.getAllByRole('checkbox', { name: `Include ${g.name}` })[0])
    expect(within(dialog()).getByText(`The 1 entry will owe a pick for ${g.name}. You can email them from the Entries card.`)).toBeInTheDocument()
  })

  it('asks before dropping a bowl when entries are in', async () => {
    const fetchMock = mockFetch()
    const [g, games] = withBowl({ included: true })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={116} />)
    fireEvent.click(screen.getAllByRole('checkbox', { name: `Include ${g.name}` })[0])
    expect(within(dialog()).getByText(`Everyone's pick for ${g.name} is deleted. This can't be undone.`)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Drop game' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toMatchObject({ action: 'set_included', gameId: g.id, included: false })
    await closed()
  })

  it('posts a toggle at once when there are no entries', async () => {
    const fetchMock = mockFetch()
    const [g, games] = withBowl({ included: false })
    render(<BowlGamesCard bowlPool={{ ...pool25, entries_open: false }} games={games} entryCount={0} />)
    fireEvent.click(screen.getAllByRole('checkbox', { name: `Include ${g.name}` })[0])
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toMatchObject({ action: 'set_included', gameId: g.id, included: true })
    await waitFor(() => expect(screen.getAllByRole('checkbox', { name: `Include ${g.name}` })[0]).toBeEnabled())
  })

  it('describes a disabled box by its reason, as text on the row', () => {
    const [g, games] = withBowl({ included: false, away_team: null })
    render(<BowlGamesCard bowlPool={{ ...pool25, entries_open: true }} games={games} entryCount={3} />)
    const box = screen.getAllByRole('checkbox', { name: `Include ${g.name}` })[0]
    expect(box).toBeDisabled()
    expect(box).toHaveAccessibleDescription("That game doesn't have both teams yet.")
    expect(screen.getAllByText("That game doesn't have both teams yet.").length).toBeGreaterThan(0)
  })

  it('after the lock: every box disabled and described by the one lock line, each bowl row has Void', () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    render(<BowlGamesCard bowlPool={pool25} games={rows2025} entryCount={2} />)
    for (const b of screen.getAllByRole('checkbox')) {
      expect(b).toBeDisabled()
      expect(b).toHaveAccessibleDescription(LOCKED_REASON)
    }
    expect(screen.getAllByText(LOCKED_REASON)).toHaveLength(1)
    const bowls = rows2025.filter(r => r.round === 'bowl' && !r.voided)
    expect(screen.getAllByRole('button', { name: 'Void' })).toHaveLength(bowls.length * 2) // table + phone list
  })

  it('voids a bowl with a reason of 3 to 120 characters', async () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    const fetchMock = mockFetch()
    render(<BowlGamesCard bowlPool={pool25} games={rows2025} entryCount={2} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Void' })[0])
    expect(within(dialog()).getByText('The game is voided: it scores 0 for everyone.')).toBeInTheDocument()
    expect(within(dialog()).queryByText(/people will see/)).not.toBeInTheDocument()
    fireEvent.change(within(dialog()).getByLabelText('Reason'), { target: { value: 'no' } })
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Void game' }))
    expect(within(dialog()).getByText('Say why in 3 to 120 characters.')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.change(within(dialog()).getByLabelText('Reason'), { target: { value: 'Lightning, no result' } })
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Void game' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toMatchObject({ action: 'void_game', reason: 'Lightning, no result' })
    await closed()
  })

  it('a dropped bowl shows no held change, no tag and no button for it', () => {
    const [g, games] = withBowl({ included: false, pending_change: swap(MIAMI, IOWA_ST) })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={5} />)
    expect(screen.getAllByRole('checkbox', { name: `Include ${g.name}` }).length).toBeGreaterThan(0)
    expect(screen.queryByText(/ESPN now lists/)).not.toBeInTheDocument()
    expect(screen.queryByText('Change pending')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Use these teams' })).not.toBeInTheDocument()
  })

  it('after the lock, a dropped bowl has no Void or Void this game', () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    const [, games] = withBowl({ included: false, pending_change: CANCELED })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={5} />)
    expect(screen.queryByRole('button', { name: 'Void this game' })).not.toBeInTheDocument()
    const counted = rows2025.filter(r => r.round === 'bowl' && !r.voided && r.id !== firstBowl().id)
    expect(screen.getAllByRole('button', { name: 'Void' })).toHaveLength(counted.length * 2) // table + phone list
  })

  it('clears a row\'s error once that row\'s held change is different', async () => {
    mockFetch({ ok: false, body: { error: 'This changed again. Look at it and confirm again.' } })
    const [g, games] = withBowl({ pending_change: CANCELED })
    const { rerender } = render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={5} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Drop this game' })[0])
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Drop this game' }))
    expect((await screen.findAllByText('This changed again. Look at it and confirm again.')).length).toBeGreaterThan(0)
    // Same rows again (an unrelated refresh): the error stays.
    rerender(<BowlGamesCard bowlPool={pool25} games={games.map(r => ({ ...r }))} entryCount={5} />)
    expect(screen.getAllByText('This changed again. Look at it and confirm again.').length).toBeGreaterThan(0)
    // The refresh brings what ESPN lists now: the old error no longer applies.
    rerender(<BowlGamesCard bowlPool={pool25} games={games.map(r => (r.id === g.id ? { ...r, pending_change: swap(MIAMI, IOWA_ST) } : r))} entryCount={5} />)
    expect(screen.queryByText('This changed again. Look at it and confirm again.')).not.toBeInTheDocument()
  })

  it('shows the table from lg up and stacked rows below, so a tablet never scrolls the Include box away', () => {
    render(<BowlGamesCard bowlPool={pool25} games={rows2025} entryCount={0} />)
    const table = screen.getByRole('table')
    expect(table.parentElement).toHaveClass('hidden', 'lg:block')
    expect(table.parentElement).not.toHaveClass('md:block')
    const list = screen.getAllByRole('list').find(l => l.tagName === 'UL')!
    expect(list).toHaveClass('lg:hidden')
    expect(list).not.toHaveClass('md:hidden')
  })

  it('shows a voided row with its reason and Undo void', async () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    const fetchMock = mockFetch()
    const [g, games] = withBowl({ voided: true, void_reason: 'Lightning, no result' })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={2} />)
    expect(screen.getAllByText('Voided: Lightning, no result').length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Undo void' })[0])
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toEqual({ bowlPoolId: pool25.id, action: 'unvoid_game', gameId: g.id })
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Undo void' })[0]).toBeEnabled())
  })
})

describe('BowlEntrantsCard: why an email was not sent', () => {
  const entrant = {
    id: 'en-1', name: 'Pat', email: 'pat@example.com', active: true, entryCount: 1, entries: [{ id: 'ey-1', entryName: 'Pat Picks', verified: false }],
    confirmation_sent_at: null, confirmation_error: 'Mailbox unavailable', created_at: '2026-12-06T10:00:00.000Z',
    owes: 0, repick_notice_sent_at: null, repick_notice_error: null,
  }

  it('a tap opens the reason and leaves it open (a phone sends a mouse-enter just before the click)', () => {
    render(<BowlEntrantsCard bowlPoolId="bp-1" entryCount={1} entrants={[entrant]} owed={{ people: 0, entries: 0, notEmailed: 0, skipped: 0 }} />)
    const trigger = screen.getAllByRole('button', { name: 'Email not sent. Show why' })[0]
    fireEvent.mouseEnter(trigger)
    expect(screen.queryByText('Mailbox unavailable')).not.toBeInTheDocument()
    fireEvent.click(trigger)
    expect(screen.getByText('Mailbox unavailable')).toBeInTheDocument()
    fireEvent.mouseLeave(trigger)
    expect(screen.getByText('Mailbox unavailable')).toBeInTheDocument()
    fireEvent.click(trigger)
    expect(screen.queryByText('Mailbox unavailable')).not.toBeInTheDocument()
  })
})

describe('BowlSettingsCard: the edit switch', () => {
  it('says what the switch does and what off means, with no promise of a later date', () => {
    render(<BowlSettingsCard bowlPool={pool25} games={rows2025} poolStatus="open" entryCount={0} />)
    expect(screen.getByText('Let people change their picks until the lock')).toBeInTheDocument()
    expect(
      screen.getByText('Off: an entry is final once submitted. A game whose teams change can always be re-picked.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Wednesday/)).not.toBeInTheDocument()
  })
})

describe('BowlSettingsCard: opening the public sheet', () => {
  it('has a link to the public sheet, in a new tab, before the button that copies it', () => {
    render(<BowlSettingsCard bowlPool={{ ...pool25, lock_at: '2099-01-01T00:00:00.000Z' }} games={rows2025} poolStatus="open" entryCount={0} />)
    const open = screen.getByRole('link', { name: 'Open sheet' })
    expect(open).toHaveAttribute('href', `/bowls/${pool25.public_slug}`)
    expect(open).toHaveAttribute('target', '_blank')
    expect(open.compareDocumentPosition(screen.getByRole('button', { name: 'Copy link' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('BowlSettingsCard: finishing the pool', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-30T12:00:00Z')) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const HEADLINE = 'Winner: Alpha · 12 points'
  const DETAIL = 'On the tiebreaker: guessed 50, the game had 48.'
  const UNREAD = 'The winner could not be read just now. Reload this page before you finish the pool.'
  type Finish = { over: boolean; headline: string | null; detail: string | null; open: string[] }
  const over: Finish = { over: true, headline: HEADLINE, detail: DETAIL, open: [] }
  const finishCard = (finish: Finish, poolStatus = 'open', entryCount = 3) =>
    render(<BowlSettingsCard bowlPool={pool25} games={rows2025} poolStatus={poolStatus} entryCount={entryCount} finish={finish} />)

  it('shows no Result section while games remain', () => {
    finishCard({ over: false, headline: null, detail: null, open: [] })
    expect(screen.queryByText('Result')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Finish the pool' })).not.toBeInTheDocument()
  })

  it('names the games still open, and offers no button, when the championship is done but the pool is not over', () => {
    finishCard({ over: false, headline: null, detail: null, open: ['Pop-Tarts Bowl', "Semifinal · 1 and 4 seeds' side"] })
    expect(screen.getByText('Result')).toBeInTheDocument()
    expect(screen.getByText("Not over yet. Still open: Pop-Tarts Bowl, Semifinal · 1 and 4 seeds' side.")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Finish the pool' })).not.toBeInTheDocument()
    expect(screen.queryByText(UNREAD)).not.toBeInTheDocument()
  })

  it('shows the winner and "Finish the pool" once the pool is over, and posts finish_pool only after the confirmation', async () => {
    const fetchMock = mockFetch()
    finishCard(over)
    expect(screen.getByText('Result')).toBeInTheDocument()
    expect(screen.getByText(HEADLINE)).toBeInTheDocument()
    expect(screen.getByText(DETAIL)).toBeInTheDocument()
    expect(screen.queryByText(UNREAD)).not.toBeInTheDocument()
    expect(screen.getByText('Marks the pool finished so it can be archived. Scores stop updating from ESPN.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Finish the pool' }))
    expect(within(dialog()).getByText('Finish the pool?')).toBeInTheDocument()
    expect(within(dialog()).getByText('This cannot be undone. Scores stop updating from ESPN, so wait until the final score is right.')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
    await closed()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Finish the pool' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Finish the pool' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toEqual({ bowlPoolId: pool25.id, action: 'finish_pool' })
  })

  it('says the winner could not be read, above the button, when the pool is over with entries and no winner line', () => {
    finishCard({ over: true, headline: null, detail: null, open: [] }, 'open', 3)
    const unread = screen.getByText(UNREAD)
    const button = screen.getByRole('button', { name: 'Finish the pool' })
    expect(unread.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByText('No entries were in when picks locked.')).not.toBeInTheDocument()
  })

  it('shows a refusal in the toast', async () => {
    mockFetch({ ok: false, body: { error: 'The pool is not over yet. Every game must be final or voided.' } })
    finishCard(over)
    fireEvent.click(screen.getByRole('button', { name: 'Finish the pool' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Finish the pool' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The pool is not over yet. Every game must be final or voided.'))
  })

  it('says "No entries were in when picks locked." when the pool is over with no entries', () => {
    finishCard({ over: true, headline: null, detail: null, open: [] }, 'open', 0)
    expect(screen.getByText('No entries were in when picks locked.')).toBeInTheDocument()
    expect(screen.queryByText(UNREAD)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finish the pool' })).toBeInTheDocument()
  })

  it('shows "Finished." and no button, and "Final" in the Entries line, once the pool is completed', () => {
    finishCard(over, 'completed')
    expect(screen.getByText('Finished.')).toBeInTheDocument()
    expect(screen.getByText(HEADLINE)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Finish the pool' })).not.toBeInTheDocument()
    expect(screen.getByText('Final')).toBeInTheDocument()
    expect(screen.queryByText('Locked')).not.toBeInTheDocument()
  })
})

describe('BowlEntrantsCard: fixing people and entries', () => {
  const pat = {
    id: 'en-1', name: 'Pat', email: 'pat@example.com', active: true, entryCount: 1, entries: [{ id: 'ey-1', entryName: 'Pat Picks', verified: false }],
    confirmation_sent_at: '2026-12-06T10:00:00.000Z', confirmation_error: null, created_at: '2026-12-06T10:00:00.000Z',
    owes: 0, repick_notice_sent_at: null, repick_notice_error: null,
  }
  const two = { ...pat, id: 'en-2', name: 'Sam', email: 'sam@example.com', entryCount: 2, entries: [{ id: 'ey-2', entryName: 'Sam A', verified: false }, { id: 'ey-3', entryName: 'Sam B', verified: false }] }
  const off = { ...pat, id: 'en-3', name: 'Lee', email: 'lee@example.com', active: false }
  const card = (entrants = [pat, two, off]) => render(<BowlEntrantsCard bowlPoolId="bp-1" entryCount={4} entrants={entrants} owed={{ people: 0, entries: 0, notEmailed: 0, skipped: 0 }} />)
  const dlg = () => screen.getByRole('dialog')
  afterEach(() => { vi.unstubAllGlobals() })

  it('has no line about Wednesday', () => {
    const { container } = card()
    expect(container.textContent).not.toMatch(/Wednesday/)
  })

  it('shows the table from lg up, with the name, email and confirmation cells free to wrap', () => {
    const long = { ...pat, email: 'a.very.long.address.for.someone@an-equally-long-company-domain.example.com' }
    card([long])
    const table = screen.getByRole('table')
    expect(table.parentElement!.parentElement).toHaveClass('hidden', 'lg:block')
    const list = screen.getAllByRole('list').find(l => l.tagName === 'UL')!
    expect(list).toHaveClass('lg:hidden')
    expect(within(table).getByRole('cell', { name: long.email })).toHaveClass('whitespace-normal', 'break-all')
    expect(within(table).getByRole('cell', { name: /^Email sent/ })).toHaveClass('whitespace-normal')
    expect(within(table).getByRole('cell', { name: /^Email sent/ }).querySelector('.whitespace-nowrap')).toBeNull()
    expect(within(table).getByRole('cell', { name: 'Pat' })).toHaveClass('whitespace-normal')
  })

  it('says what Save did in a status line inside the dialog, the failed email most of all', async () => {
    for (const [emailed, line] of [
      [false, 'Saved, but the email did not go out. Use Resend.'],
      [true, 'Saved. The new private link was emailed.'],
      [null, 'Saved'],
    ] as const) {
      mockFetch({ ok: true, body: { success: true, emailed } })
      const { unmount } = card([pat])
      fireEvent.click(screen.getAllByRole('button', { name: 'Manage' })[0])
      fireEvent.change(within(dlg()).getByLabelText('Email'), { target: { value: 'new@example.com' } })
      fireEvent.click(within(dlg()).getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(within(dlg()).getByRole('status')).toHaveTextContent(line))
      unmount()
    }
  })

  it('always explains Disabled beside the button, for an active person too', () => {
    card([pat])
    fireEvent.click(screen.getAllByRole('button', { name: 'Manage' })[0])
    const text = "Disabled: the private link stops working and this email can't add entries. The entries stay in the pool."
    expect(within(dlg()).getByText(text)).toBeInTheDocument()
    expect(within(dlg()).getByRole('button', { name: 'Disable link' })).toHaveAccessibleDescription(text)
  })

  it('Manage opens a dialog with the name, email and entries', () => {
    card([pat])
    fireEvent.click(screen.getAllByRole('button', { name: 'Manage' })[0])
    expect(within(dlg()).getByLabelText('Name')).toHaveValue('Pat')
    expect(within(dlg()).getByLabelText('Email')).toHaveValue('pat@example.com')
    expect(within(dlg()).getByText('Pat Picks')).toBeInTheDocument()
    expect(within(dlg()).getByText('Changing the email makes a new private link and sends it to the new address. The old link stops working.')).toBeInTheDocument()
  })

  it('Save posts only what changed', async () => {
    const fetchMock = mockFetch({ ok: true, body: { success: true, emailed: true } })
    card([pat])
    fireEvent.click(screen.getAllByRole('button', { name: 'Manage' })[0])
    fireEvent.change(within(dlg()).getByLabelText('Email'), { target: { value: 'new@example.com' } })
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toEqual({ bowlPoolId: 'bp-1', action: 'update_entrant', entrantId: 'en-1', email: 'new@example.com' })
  })

  it('shows an error from the server inside the dialog', async () => {
    mockFetch({ ok: false, body: { error: 'Someone else in this pool already uses that email.' } })
    card([pat])
    fireEvent.click(screen.getAllByRole('button', { name: 'Manage' })[0])
    fireEvent.change(within(dlg()).getByLabelText('Email'), { target: { value: 'new@example.com' } })
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Save' }))
    expect(await within(dlg()).findByText('Someone else in this pool already uses that email.')).toBeInTheDocument()
  })

  it('removing an only entry says the person leaves too, and posts nothing until confirmed', async () => {
    const fetchMock = mockFetch({ ok: true, body: { success: true, removedPerson: true } })
    card([pat])
    fireEvent.click(screen.getAllByRole('button', { name: 'Manage' })[0])
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Remove' }))
    expect(within(dlg()).getByText(/Remove “Pat Picks”\? Its picks are deleted\. This can't be undone\./)).toBeInTheDocument()
    expect(within(dlg()).getByText("It is Pat's only entry, so Pat leaves the pool too.")).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Remove entry' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toEqual({ bowlPoolId: 'bp-1', action: 'remove_entry', entryId: 'ey-1' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('removing one of two entries has no only-entry sentence', () => {
    card([two])
    fireEvent.click(screen.getAllByRole('button', { name: 'Manage' })[0])
    fireEvent.click(within(dlg()).getAllByRole('button', { name: 'Remove' })[1])
    expect(within(dlg()).getByText(/Remove “Sam B”\?/)).toBeInTheDocument()
    expect(within(dlg()).queryByText(/only entry/)).not.toBeInTheDocument()
  })

  it('a disabled person has a Disabled tag and Enable link', async () => {
    const fetchMock = mockFetch()
    card([off])
    expect(screen.getAllByText('Disabled').length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Manage' })[0])
    expect(within(dlg()).getByText("Disabled: the private link stops working and this email can't add entries. The entries stay in the pool.")).toBeInTheDocument()
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Enable link' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toEqual({ bowlPoolId: 'bp-1', action: 'set_active', entrantId: 'en-3', active: true })
  })

  it('an active person offers Disable link', async () => {
    const fetchMock = mockFetch()
    card([pat])
    expect(screen.queryByText('Disabled')).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Manage' })[0])
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Disable link' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(lastBody(fetchMock)).toMatchObject({ action: 'set_active', active: false })
  })
})

describe('BowlEntrantsCard: who owes a pick', () => {
  const base = {
    id: 'en-1', name: 'Pat', email: 'pat@example.com', active: true, entryCount: 1, entries: [{ id: 'ey-1', entryName: 'Pat Picks', verified: false }],
    confirmation_sent_at: '2026-12-06T10:00:00.000Z', confirmation_error: null, created_at: '2026-12-06T10:00:00.000Z',
    owes: 0, repick_notice_sent_at: null as string | null, repick_notice_error: null as string | null,
  }
  const pat = base
  const sam = { ...base, id: 'en-2', name: 'Sam', email: 'sam@example.com', owes: 1 }
  const lee = { ...base, id: 'en-3', name: 'Lee', email: 'lee@example.com', owes: 2 }
  const OWED = { people: 2, entries: 2, notEmailed: 2, skipped: 0 }
  const reply = (over: Record<string, unknown> = {}) => ({ success: true, sent: 2, failed: 0, remaining: 0, skipped: 0, quota: false, last: 'en-3', ...over })
  const card = (owed = OWED, entrants = [pat, sam, lee]) =>
    render(<BowlEntrantsCard bowlPoolId="bp-1" entryCount={3} entrants={entrants} owed={owed} />)
  const alert = () => screen.getByRole('alertdialog')
  const confirm = () => fireEvent.click(within(alert()).getByRole('button', { name: 'Send emails' }))
  /** Fetch answers each call from the list, in order. */
  const replies = (...bodies: unknown[]) => {
    const fn = vi.fn()
    for (const b of bodies) fn.mockResolvedValueOnce({ ok: true, json: async () => b })
    vi.stubGlobal('fetch', fn)
    return fn
  }
  const body = (fn: ReturnType<typeof vi.fn>, n: number) => JSON.parse((fn.mock.calls[n] as unknown as [string, { body: string }])[1].body)
  afterEach(() => { vi.unstubAllGlobals() })

  it('shows the banner and the Email them button for who owes, and neither when nobody does', () => {
    const { unmount } = card()
    expect(screen.getByText('2 people owe a pick (2 entries).')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Email them (2)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remind everyone who still owes (2)' })).toBeInTheDocument()
    unmount()
    card({ people: 0, entries: 0, notEmailed: 0, skipped: 0 }, [pat])
    expect(screen.queryByText(/owe a pick/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Email them/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Remind everyone/ })).not.toBeInTheDocument()
  })

  it('hides Email them at zero but keeps the reminder, whose count (on the button and in the dialog) leaves out the skipped', () => {
    card({ people: 3, entries: 4, notEmailed: 0, skipped: 1 })
    expect(screen.queryByRole('button', { name: /Email them/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remind everyone who still owes (2)' }))
    expect(within(alert()).getByText('Sends one email to each of 2 people with their private link. The email service allows about 100 a day across all pools.')).toBeInTheDocument()
  })

  it('says "1 person" in the confirm sentence when one email will go', () => {
    card({ people: 1, entries: 1, notEmailed: 1, skipped: 0 }, [pat, sam])
    fireEvent.click(screen.getByRole('button', { name: 'Email them (1)' }))
    expect(within(alert()).getByText('Sends one email to 1 person with their private link. The email service allows about 100 a day across all pools.')).toBeInTheDocument()
  })

  it('shows the skipped count before any run, beside the owe sentence', () => {
    card({ people: 3, entries: 3, notEmailed: 2, skipped: 1 })
    expect(screen.getByText('3 people owe a pick (3 entries).')).toBeInTheDocument()
    expect(screen.getByText('1 skipped: their confirmation email never went out. Fix the email first.')).toBeInTheDocument()
  })

  it('after the lock: keeps the owe sentence, with no email buttons and no skipped line', () => {
    render(<BowlEntrantsCard bowlPoolId="bp-1" entryCount={3} entrants={[pat, sam, lee]} owed={{ people: 3, entries: 3, notEmailed: 2, skipped: 1 }} picksLocked />)
    expect(screen.getByText('3 people owe a pick (3 entries).')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Email them/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Remind everyone/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/skipped/)).not.toBeInTheDocument()
  })

  it('after a clean run, says how many were emailed, one person or many', async () => {
    replies(reply({ sent: 2 }))
    const { unmount } = card()
    fireEvent.click(screen.getByRole('button', { name: 'Email them (2)' }))
    confirm()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Emailed 2 people.'))
    unmount()
    replies(reply({ sent: 1 }))
    card()
    fireEvent.click(screen.getByRole('button', { name: 'Email them (2)' }))
    confirm()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Emailed 1 person.'))
  })

  it('counts only the emails that went out, in the progress line and the result, and says how many failed', async () => {
    let finish: (v: unknown) => void = () => {}
    const fn = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => reply({ sent: 1, failed: 1, remaining: 2, last: 'en-2' }) })
      .mockImplementationOnce(() => new Promise(r => { finish = r }))
    vi.stubGlobal('fetch', fn)
    card({ people: 4, entries: 4, notEmailed: 4, skipped: 0 })
    fireEvent.click(screen.getByRole('button', { name: 'Email them (4)' }))
    confirm()
    expect(await screen.findByText('Emailed 1 of 4…')).toBeInTheDocument()
    finish({ ok: true, json: async () => reply({ sent: 1, failed: 0, remaining: 0, last: 'en-3' }) })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Emailed 2 people.'))
    expect(screen.getByRole('status')).toHaveTextContent('1 could not be sent. See “Notice not sent” on their rows.')
  })

  it('a reminder that sends nothing because everyone was just reminded says so', async () => {
    replies(reply({ sent: 0, failed: 0, remaining: 0 }))
    card()
    fireEvent.click(screen.getByRole('button', { name: 'Remind everyone who still owes (2)' }))
    confirm()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Nobody was emailed: everyone who owes was reminded in the last 10 minutes.'))
    expect(screen.getByRole('status')).not.toHaveTextContent('Emailed 0')
  })

  it('a run that finds no one to email says so, and does not blame the 10 minutes', async () => {
    // The card was a moment old: everyone picked before the button was pressed, so nobody was tried.
    replies(reply({ sent: 0, failed: 0, remaining: 0, last: null }))
    card()
    fireEvent.click(screen.getByRole('button', { name: 'Remind everyone who still owes (2)' }))
    confirm()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Nobody was emailed: there was no one left to email.'))
    expect(screen.getByRole('status')).not.toHaveTextContent('last 10 minutes')
    expect(screen.getByRole('status')).not.toHaveTextContent('Emailed 0')
  })

  it('hides the reminder when everyone who owes is skipped', () => {
    card({ people: 1, entries: 1, notEmailed: 0, skipped: 1 })
    expect(screen.queryByRole('button', { name: /Remind everyone/ })).not.toBeInTheDocument()
  })

  it('posts nothing until confirmed, then posts the mode', async () => {
    const fetchMock = replies(reply())
    card()
    fireEvent.click(screen.getByRole('button', { name: 'Email them (2)' }))
    expect(within(alert()).getByText('Sends one email to each of 2 people with their private link. The email service allows about 100 a day across all pools.')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    confirm()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(body(fetchMock, 0)).toEqual({ bowlPoolId: 'bp-1', action: 'notify_repick', mode: 'new' })
  })

  it('the reminder posts mode all behind the same confirm', async () => {
    const fetchMock = replies(reply())
    card()
    fireEvent.click(screen.getByRole('button', { name: 'Remind everyone who still owes (2)' }))
    expect(fetchMock).not.toHaveBeenCalled()
    confirm()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(body(fetchMock, 0)).toEqual({ bowlPoolId: 'bp-1', action: 'notify_repick', mode: 'all' })
  })

  it('calls again with the cursor while some remain, shows progress, and adds the counts up', async () => {
    let finish: (v: unknown) => void = () => {}
    const fn = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => reply({ sent: 1, remaining: 1, last: 'en-2' }) })
      .mockImplementationOnce(() => new Promise(r => { finish = r }))
    vi.stubGlobal('fetch', fn)
    card()
    fireEvent.click(screen.getByRole('button', { name: 'Email them (2)' }))
    confirm()
    expect(await screen.findByText('Emailed 1 of 2…')).toBeInTheDocument()
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2))
    expect(body(fn, 1)).toEqual({ bowlPoolId: 'bp-1', action: 'notify_repick', mode: 'new', after: 'en-2' })
    finish({ ok: true, json: async () => reply({ sent: 1, remaining: 0, last: 'en-3' }) })
    await waitFor(() => expect(screen.queryByText(/^Emailed \d+ of/)).not.toBeInTheDocument())
    expect(screen.getByRole('status')).toHaveTextContent('Emailed 2 people.')
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('keeps the cursor in mode all too', async () => {
    const fn = replies(reply({ sent: 1, remaining: 1, last: 'en-2' }), reply({ sent: 1, remaining: 0, last: 'en-3' }))
    card()
    fireEvent.click(screen.getByRole('button', { name: 'Remind everyone who still owes (2)' }))
    confirm()
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2))
    expect(body(fn, 1)).toEqual({ bowlPoolId: 'bp-1', action: 'notify_repick', mode: 'all', after: 'en-2' })
  })

  it('stops when a reply sent nobody, and says how many could not be sent', async () => {
    const fn = replies(reply({ sent: 0, failed: 1, remaining: 1, last: 'en-2' }))
    card()
    fireEvent.click(screen.getByRole('button', { name: 'Email them (2)' }))
    confirm()
    expect(await screen.findByText('1 could not be sent. See “Notice not sent” on their rows.')).toBeInTheDocument()
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('sums failures across calls', async () => {
    replies(reply({ sent: 1, failed: 1, remaining: 1, last: 'en-2' }), reply({ sent: 1, failed: 1, remaining: 0, last: 'en-3' }))
    card({ people: 4, entries: 4, notEmailed: 4, skipped: 0 })
    fireEvent.click(screen.getByRole('button', { name: 'Email them (4)' }))
    confirm()
    expect(await screen.findByText('2 could not be sent. See “Notice not sent” on their rows.')).toBeInTheDocument()
  })

  it('stops on quota and says when to try again, for a daily or a monthly limit', async () => {
    const fn = replies(reply({ sent: 1, remaining: 1, quota: true, last: 'en-2' }))
    card()
    fireEvent.click(screen.getByRole('button', { name: 'Email them (2)' }))
    confirm()
    expect(await screen.findByText("The email service's sending limit is used up, so the rest did not go. Try again tomorrow. If it is refused again, the monthly limit is used up.")).toBeInTheDocument()
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('says how many were skipped because their confirmation never went out, once, after a run too', async () => {
    replies(reply({ skipped: 1 }))
    card({ people: 3, entries: 3, notEmailed: 2, skipped: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Email them (2)' }))
    confirm()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Emailed 2 people.'))
    expect(screen.getAllByText('1 skipped: their confirmation email never went out. Fix the email first.')).toHaveLength(1)
  })

  it('shows the server error and stops', async () => {
    const fn = vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'Picks are locked. Nobody can make a pick now.' }) })
    vi.stubGlobal('fetch', fn)
    card()
    fireEvent.click(screen.getByRole('button', { name: 'Email them (2)' }))
    confirm()
    expect(await screen.findByText('Picks are locked. Nobody can make a pick now.')).toBeInTheDocument()
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('disables both buttons while a run is going, so a second run cannot start', async () => {
    let finish: (v: unknown) => void = () => {}
    const fn = vi.fn().mockImplementation(() => new Promise(r => { finish = r }))
    vi.stubGlobal('fetch', fn)
    card()
    fireEvent.click(screen.getByRole('button', { name: 'Email them (2)' }))
    confirm()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Email them (2)' })).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Remind everyone who still owes (2)' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Email them (2)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remind everyone who still owes (2)' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(fn).toHaveBeenCalledTimes(1)
    finish({ ok: true, json: async () => reply() })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Email them (2)' })).toBeEnabled())
  })

  it('shows what each person owes on their row, and the switch filters to them', () => {
    card()
    expect(screen.getAllByText('Owes 1').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Owes 2').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Pat').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('switch', { name: 'Owes a pick' }))
    expect(screen.queryAllByText('Pat')).toHaveLength(0)
    expect(screen.getAllByText('Sam').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Lee').length).toBeGreaterThan(0)
  })

  it('shows Notice not sent on someone who still owes, with the reason on tap', () => {
    card(OWED, [pat, { ...sam, repick_notice_error: 'Mailbox full' }, { ...pat, id: 'en-9', name: 'Done', repick_notice_error: 'old problem' }])
    const triggers = screen.getAllByRole('button', { name: 'Notice not sent. Show why' })
    expect(triggers.length).toBeGreaterThan(0)
    fireEvent.click(triggers[0])
    expect(screen.getByText('Mailbox full')).toBeInTheDocument()
    expect(screen.queryByText('old problem')).not.toBeInTheDocument()
  })
})

describe('BowlSettingsCard: the public link heading', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }) })
  afterEach(() => { vi.useRealTimers() })

  it('is the public link before the lock', () => {
    vi.setSystemTime(new Date('2026-12-08T12:00:00Z'))
    render(<BowlSettingsCard bowlPool={pool25} games={rows2025} poolStatus="open" entryCount={2} />)
    expect(screen.getByText('Public link')).toBeInTheDocument()
    expect(screen.queryByText('Leaderboard link')).not.toBeInTheDocument()
    const open = screen.getByRole('link', { name: 'Open sheet' })
    expect(open).toHaveAttribute('href', `/bowls/${pool25.public_slug}`)
    expect(open).toHaveAttribute('target', '_blank')
    // The button to open the sheet comes before the one that copies its link.
    expect(open.compareDocumentPosition(screen.getByRole('button', { name: 'Copy link' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('calls the public link the leaderboard link once picks are locked', () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    render(<BowlSettingsCard bowlPool={pool25} games={rows2025} poolStatus="open" entryCount={2} />)
    expect(screen.getByText('Leaderboard link')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open leaderboard' })).toHaveAttribute('href', `/bowls/${pool25.public_slug}`)
    expect(screen.queryByText('Public link')).not.toBeInTheDocument()
    expect(screen.getByText(`/bowls/${pool25.public_slug}`)).toBeInTheDocument()
  })
})

describe('BowlGamesCard: matching a playoff row to ESPN by hand', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-08T12:00:00Z')) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks() })

  const OPTIONS = [
    { espnEventId: 'e1', name: 'Semifinal', kickoffAt: '2027-01-09T00:30:00Z', kickoffTbd: false, teams: ['MI', 'IA'] },
    { espnEventId: 'e2', name: 'Semifinal', kickoffAt: '2027-01-10T00:30:00Z', kickoffTbd: true, teams: [] },
  ]
  type Reply = { ok: boolean; body: unknown }
  /** A fetch that answers by the action in the request body. */
  function routeFetch(replies: Record<string, Reply | Reply[]>) {
    const fn = vi.fn(async (_url: string, init: { body: string }) => {
      const action = JSON.parse(init.body).action ?? 'sync'
      const r = replies[action] ?? { ok: true, body: {} }
      const reply = Array.isArray(r) ? (r.length > 1 ? r.shift()! : r[0]) : r
      return { ok: reply.ok, json: async () => reply.body }
    })
    vi.stubGlobal('fetch', fn)
    return fn
  }
  const bodies = (fn: ReturnType<typeof routeFetch>) => fn.mock.calls.map(c => JSON.parse(c[1].body))
  const slotRow = (slot: string, over: Partial<BowlGameRow> = {}): [BowlGameRow, BowlGameRow[]] => {
    // Every other playoff row stays matched, so the one under test has the only Match by hand button.
    const g = { ...rows2025.find(r => r.bracket_slot === slot)!, espn_event_id: null, home_team: null, away_team: null, ...over } as BowlGameRow
    return [g, rows2025.map(r => (r.id === g.id ? g : r))]
  }
  const matchDialog = () => screen.getByRole('dialog')
  const openDialog = async () => {
    fireEvent.click(screen.getAllByRole('button', { name: 'Match by hand' })[0])
    await waitFor(() => expect(within(matchDialog()).queryByText("Loading ESPN's games…")).not.toBeInTheDocument())
  }

  it('says a matched playoff row is matched and an unmatched one is not, with Match by hand only on the unmatched one', () => {
    render(<BowlGamesCard bowlPool={pool25} games={rowsPlaceholders} entryCount={0} />)
    const unmatched = 'Not matched to an ESPN game yet. It matches by itself once ESPN names a team in it.'
    // 11 placeholder playoff rows, each in both layouts
    expect(screen.getAllByText(unmatched)).toHaveLength(22)
    expect(screen.getAllByRole('button', { name: 'Match by hand' })).toHaveLength(22)
    expect(screen.queryByText('Matched to an ESPN game.')).not.toBeInTheDocument()
  })

  it('has one pair of match lines and buttons for a single unmatched row among matched ones', () => {
    const [, games] = slotRow('SFA')
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    expect(screen.getAllByRole('button', { name: 'Match by hand' })).toHaveLength(2)
    expect(screen.getAllByText('Matched to an ESPN game.')).toHaveLength(20)
  })

  it('says a matched row is matched and gives it no Match by hand button', () => {
    render(<BowlGamesCard bowlPool={pool25} games={rows2025} entryCount={0} />)
    expect(screen.getAllByText('Matched to an ESPN game.')).toHaveLength(22)
    expect(screen.queryByText(/Not matched to an ESPN game yet/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Match by hand' })).not.toBeInTheDocument()
  })

  it('shows no match line or button on a bowl row', () => {
    const bowls = rows2025.filter(r => r.round === 'bowl')
    render(<BowlGamesCard bowlPool={pool25} games={bowls} entryCount={0} />)
    expect(screen.queryByText(/ESPN game/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Match by hand' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Unmatch' })).not.toBeInTheDocument()
  })

  it('shows the match lines and buttons after the lock too', () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    render(<BowlGamesCard bowlPool={pool25} games={rowsPlaceholders} entryCount={2} />)
    expect(screen.getAllByRole('button', { name: 'Match by hand' })).toHaveLength(22)
  })

  it("opens the dialog, lists ESPN's games with Central kickoff, and enables Match only once one is chosen", async () => {
    const fetchMock = routeFetch({ slot_options: { ok: true, body: { options: OPTIONS } } })
    const [g, games] = slotRow('SFA')
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Match by hand' })[0])
    expect(within(matchDialog()).getByText("Loading ESPN's games…")).toBeInTheDocument()
    expect(within(matchDialog()).getByText("Match by hand: Semifinal · 1 and 4 seeds' side")).toBeInTheDocument()
    await within(matchDialog()).findByRole('radio', { name: /Semifinal · .*CT · MI vs IA/ })
    expect(bodies(fetchMock)).toEqual([{ bowlPoolId: pool25.id, action: 'slot_options', gameId: g.id }])
    const radios = within(matchDialog()).getAllByRole('radio')
    expect(radios).toHaveLength(2)
    expect(radios[0]).toHaveAccessibleName('Semifinal · Fri, Jan 8, 6:30 PM CT · MI vs IA')
    expect(radios[1]).toHaveAccessibleName('Semifinal · Sat, Jan 9 time TBD')
    expect(within(matchDialog()).getByText('If this turns out wrong, the app moves the game to the right row once ESPN names a team in it.')).toHaveClass('text-ink-muted')
    const match = within(matchDialog()).getByRole('button', { name: 'Match' })
    expect(match).toBeDisabled()
    fireEvent.click(radios[1])
    expect(match).toBeEnabled()
    expect(radios[1]).toBeChecked()
    fireEvent.click(radios[0])
    expect(radios[0]).toBeChecked()
    expect(radios[1]).not.toBeChecked()
  })

  it('posts match_slot with the chosen game and says "Matched to ESPN\'s game." on success', async () => {
    const fetchMock = routeFetch({
      slot_options: { ok: true, body: { options: OPTIONS } },
      match_slot: { ok: true, body: { success: true, synced: true } },
    })
    const [g, games] = slotRow('SFA')
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    await openDialog()
    fireEvent.click(within(matchDialog()).getAllByRole('radio')[1])
    fireEvent.click(within(matchDialog()).getByRole('button', { name: 'Match' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Matched to ESPN's game."))
    expect(bodies(fetchMock).at(-1)).toEqual({ bowlPoolId: pool25.id, action: 'match_slot', gameId: g.id, espnEventId: 'e2' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('says "Matched. Press Sync to fill in the date." when the reply has synced false', async () => {
    routeFetch({
      slot_options: { ok: true, body: { options: OPTIONS } },
      match_slot: { ok: true, body: { success: true, synced: false } },
    })
    const [, games] = slotRow('SFA')
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    await openDialog()
    fireEvent.click(within(matchDialog()).getAllByRole('radio')[0])
    fireEvent.click(within(matchDialog()).getByRole('button', { name: 'Match' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Matched. Press Sync to fill in the date.'))
  })

  it('shows "Could not reach ESPN. Try again." with a Try again button when the options fail to load, and loads them on Try again', async () => {
    const fetchMock = routeFetch({
      slot_options: [
        { ok: false, body: { error: 'Could not reach ESPN. Try again.' } },
        { ok: true, body: { options: OPTIONS } },
      ],
    })
    const [, games] = slotRow('SFA')
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    await openDialog()
    expect(within(matchDialog()).getByText('Could not reach ESPN. Try again.')).toBeInTheDocument()
    expect(within(matchDialog()).queryByRole('radio')).not.toBeInTheDocument()
    fireEvent.click(within(matchDialog()).getByRole('button', { name: 'Try again' }))
    await within(matchDialog()).findAllByRole('radio')
    expect(bodies(fetchMock).filter(b => b.action === 'slot_options')).toHaveLength(2)
    expect(within(matchDialog()).queryByText('Could not reach ESPN. Try again.')).not.toBeInTheDocument()
  })

  it('says "ESPN lists no unmatched game for this round." when there is none', async () => {
    routeFetch({ slot_options: { ok: true, body: { options: [] } } })
    const [, games] = slotRow('QFA')
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    await openDialog()
    expect(within(matchDialog()).getByText('ESPN lists no unmatched game for this round.')).toBeInTheDocument()
    expect(within(matchDialog()).getByRole('button', { name: 'Match' })).toBeDisabled()
  })

  it('keeps the dialog open and shows the reason when the match is refused', async () => {
    routeFetch({
      slot_options: { ok: true, body: { options: OPTIONS } },
      match_slot: { ok: false, body: { error: 'That ESPN game is already matched to another row.' } },
    })
    const [, games] = slotRow('SFA')
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    await openDialog()
    fireEvent.click(within(matchDialog()).getAllByRole('radio')[0])
    fireEvent.click(within(matchDialog()).getByRole('button', { name: 'Match' }))
    expect(await within(matchDialog()).findByText('That ESPN game is already matched to another row.')).toBeInTheDocument()
    expect(toast.success).not.toHaveBeenCalled()
    expect(within(matchDialog()).getByRole('button', { name: 'Match' })).toBeEnabled()
  })

  it('clears a refusal once another game is chosen', async () => {
    routeFetch({
      slot_options: { ok: true, body: { options: OPTIONS } },
      match_slot: { ok: false, body: { error: 'That ESPN game is already matched to another row.' } },
    })
    const [, games] = slotRow('SFA')
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    await openDialog()
    fireEvent.click(within(matchDialog()).getAllByRole('radio')[0])
    fireEvent.click(within(matchDialog()).getByRole('button', { name: 'Match' }))
    expect(await within(matchDialog()).findByText('That ESPN game is already matched to another row.')).toBeInTheDocument()
    fireEvent.click(within(matchDialog()).getAllByRole('radio')[1])
    expect(within(matchDialog()).queryByText('That ESPN game is already matched to another row.')).not.toBeInTheDocument()
    expect(within(matchDialog()).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('closes the dialog on Cancel without writing', async () => {
    const fetchMock = routeFetch({ slot_options: { ok: true, body: { options: OPTIONS } } })
    const [, games] = slotRow('SFA')
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    await openDialog()
    fireEvent.click(within(matchDialog()).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(bodies(fetchMock).map(b => b.action)).toEqual(['slot_options'])
  })

  it('shows Unmatch only on a matched playoff row with no team named, posts unmatch_slot, and shows a refusal on the row', async () => {
    const fetchMock = routeFetch({ unmatch_slot: { ok: false, body: { error: 'This game is matched by its teams. It cannot be unmatched.' } } })
    const [g, games] = slotRow('QFA', { espn_event_id: '401', home_team: null, away_team: null })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    expect(screen.getAllByText('Matched to an ESPN game.')).toHaveLength(22)
    expect(screen.getAllByRole('button', { name: 'Unmatch' })).toHaveLength(2)
    fireEvent.click(screen.getAllByRole('button', { name: 'Unmatch' })[0])
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(bodies(fetchMock)[0]).toEqual({ bowlPoolId: pool25.id, action: 'unmatch_slot', gameId: g.id })
    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent('This game is matched by its teams. It cannot be unmatched.')
  })

  it('gives no Unmatch to a matched row a team backs or to the championship', () => {
    const named = { id: 'mi', abbr: 'MI', name: 'Miami', rank: null, logo: null }
    const [, games] = slotRow('QFA', { espn_event_id: '401', home_team: named as never })
    render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
    expect(screen.queryByRole('button', { name: 'Unmatch' })).not.toBeInTheDocument()
    cleanup()
    // A matched championship with no team named yet: still no Unmatch (the sync matches it by its round alone).
    const [, final] = slotRow('F', { espn_event_id: '401769076' })
    render(<BowlGamesCard bowlPool={pool25} games={final} entryCount={0} />)
    expect(screen.getAllByText('Matched to an ESPN game.')).toHaveLength(22)
    expect(screen.queryByRole('button', { name: 'Unmatch' })).not.toBeInTheDocument()
  })

  describe('each playoff row names its place in the bracket', () => {
    /** The playoff rows of each layout, in bracket order (they come after the bowls). */
    const playoffRows = () => ({
      table: within(screen.getByRole('table')).getAllByRole('row').slice(-11),
      list: within(screen.getAllByRole('list').find(l => l.tagName === 'UL')!).getAllByRole('listitem').slice(-11),
    })
    const SFA_LABEL = "Semifinal · 1 and 4 seeds' side"
    const SFB_LABEL = "Semifinal · 2 and 3 seeds' side"

    it('gives the two semifinal rows their own side, as a muted line, in both layouts', () => {
      render(<BowlGamesCard bowlPool={pool25} games={rowsPlaceholders} entryCount={0} />)
      const { table, list } = playoffRows()
      for (const rows of [table, list]) {
        expect(within(rows[8]).getByText(SFA_LABEL)).toHaveClass('text-ink-muted')
        expect(within(rows[9]).getByText(SFB_LABEL)).toHaveClass('text-ink-muted')
        expect(within(rows[8]).queryByText(SFB_LABEL)).not.toBeInTheDocument()
      }
    })

    it('a hand-matched semifinal reads its bowl name, its kickoff, its side and that it is matched, in that order', () => {
      const [, games] = slotRow('SFA', { espn_event_id: '401874300', name: 'Capital One Orange Bowl', kickoff_at: '2027-01-15T00:30:00.000Z' })
      render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
      const text = playoffRows().list[8].textContent!
      const at = ['Capital One Orange Bowl', 'Thu, Jan 14, 6:30 PM CT', SFA_LABEL, 'Matched to an ESPN game.'].map(s => text.indexOf(s))
      expect(at.every(i => i >= 0)).toBe(true)
      expect([...at].sort((a, b) => a - b)).toEqual(at)
    })

    it('a matched first-round row shows its pairing once, not as its title and again', () => {
      render(<BowlGamesCard bowlPool={pool25} games={rows2025} entryCount={0} />)
      const { table, list } = playoffRows()
      for (const rows of [table, list]) expect(within(rows[0]).getAllByText('First Round · 8 vs 9')).toHaveLength(1)
      expect(screen.getAllByText('First Round · 8 vs 9')).toHaveLength(2)
    })

    it('the championship shows none', () => {
      render(<BowlGamesCard bowlPool={pool25} games={rowsPlaceholders} entryCount={0} />)
      for (const rows of Object.values(playoffRows())) {
        expect(rows[10]).toHaveTextContent('National Championship')
        expect(within(rows[10]).queryByText(/^(First Round|Quarterfinal|Semifinal) · /)).not.toBeInTheDocument()
      }
    })

    it('keeps the Match by hand title clear of the close button', async () => {
      routeFetch({ slot_options: { ok: true, body: { options: OPTIONS } } })
      const [, games] = slotRow('SFA')
      render(<BowlGamesCard bowlPool={pool25} games={games} entryCount={0} />)
      await openDialog()
      expect(within(matchDialog()).getByText(`Match by hand: ${SFA_LABEL}`)).toHaveClass('pr-6')
    })
  })

  it('shows the busy message when Sync answers 409', async () => {
    routeFetch({ sync: { ok: false, body: { error: 'A sync is already running. Try again in a few seconds.' } } })
    render(<BowlGamesCard bowlPool={pool25} games={rows2025} entryCount={0} />)
    fireEvent.click(screen.getByRole('button', { name: /Sync from ESPN/ }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('A sync is already running. Try again in a few seconds.'))
  })
})

describe('BowlEntrantsCard: verified', () => {
  const base = {
    id: 'en-1', name: 'Pat', email: 'pat@example.com', active: true, entryCount: 1, entries: [{ id: 'ey-1', entryName: 'Pat Picks', verified: true }],
    confirmation_sent_at: '2026-12-06T10:00:00.000Z', confirmation_error: null, created_at: '2026-12-06T10:00:00.000Z',
    owes: 0, repick_notice_sent_at: null, repick_notice_error: null,
  }
  const sam = (a = true, b = false) => ({
    ...base, id: 'en-2', name: 'Sam', email: 'sam@example.com', entryCount: 2,
    entries: [{ id: 'ey-2', entryName: 'Sam A', verified: a }, { id: 'ey-3', entryName: 'Sam B', verified: b }],
  })
  const ui = (entrants = [base, sam()]) => (
    <BowlEntrantsCard bowlPoolId="bp-1" entryCount={3} entrants={entrants} owed={{ people: 0, entries: 0, notEmailed: 0, skipped: 0 }} />
  )
  const table = () => within(screen.getByRole('table'))
  const box = (name: string) => table().getByRole('checkbox', { name: `${name} verified` })
  /** A fetch whose replies are settled by hand, in any order. */
  let settle: Array<(ok: boolean) => void> = []
  const heldFetch = () => {
    settle = []
    const fn = vi.fn(() => new Promise(resolve => {
      settle.push(ok => resolve({ ok, json: async () => (ok ? { success: true } : { error: 'Entry not found.' }) }))
    }))
    vi.stubGlobal('fetch', fn)
    return { fn, settle }
  }
  beforeEach(() => { vi.mocked(toast.error).mockClear(); vi.mocked(toast.success).mockClear() })
  // React keeps every optimistic change until the last pending save ends, so none may outlive its test.
  afterEach(async () => {
    await act(async () => { settle.forEach(end => end(true)) })
    vi.unstubAllGlobals()
  })

  it('shows one box per entry in the person\'s row, with Unverified only beside an unchecked one', () => {
    render(ui())
    expect(table().getAllByRole('row')).toHaveLength(3) // the heading, Pat, Sam
    expect(box('Pat Picks')).toBeChecked()
    expect(box('Sam A')).toBeChecked()
    expect(box('Sam B')).not.toBeChecked()
    expect(table().getAllByText('Unverified')).toHaveLength(1)
    expect(screen.getByText('2 of 3 verified')).toBeInTheDocument()
  })

  it('has the same boxes in the stacked list for phones', () => {
    render(ui())
    const list = screen.getAllByRole('list').find(l => l.classList.contains('lg:hidden'))!
    expect(within(list).getAllByRole('checkbox').map(b => b.getAttribute('aria-label'))).toEqual(['Pat Picks verified', 'Sam A verified', 'Sam B verified'])
  })

  it('never mentions money', () => {
    const { container } = render(ui())
    expect(container.textContent).not.toMatch(/paid|pay|money|owe|fee|\$|cash|venmo/i)
  })

  it('posts the one entry, changes the box and the count at once, and follows the server after', async () => {
    const { fn, settle } = heldFetch()
    const { rerender } = render(ui())
    fireEvent.click(box('Sam B'))
    await waitFor(() => expect(box('Sam B')).toBeChecked())
    expect(screen.getByText('3 of 3 verified')).toBeInTheDocument()
    expect(fn).toHaveBeenCalledTimes(1)
    expect(lastBody(fn as never)).toEqual({ bowlPoolId: 'bp-1', action: 'set_verified', entryId: 'ey-3', verified: true })
    rerender(ui([base, sam(true, true)]))
    settle[0](true)
    await waitFor(() => expect(box('Sam B')).toBeChecked())
    // Another commissioner unchecks it: the next load wins.
    rerender(ui([base, sam(true, false)]))
    await waitFor(() => expect(box('Sam B')).not.toBeChecked())
  })

  it('unchecks too', async () => {
    const { fn } = heldFetch()
    render(ui())
    fireEvent.click(box('Pat Picks'))
    await waitFor(() => expect(box('Pat Picks')).not.toBeChecked())
    expect(lastBody(fn as never)).toMatchObject({ entryId: 'ey-1', verified: false })
  })

  it('puts the box back and names the entry when the save fails', async () => {
    const { settle } = heldFetch()
    render(ui())
    fireEvent.click(box('Sam B'))
    await waitFor(() => expect(box('Sam B')).toBeChecked())
    settle[0](false)
    await waitFor(() => expect(box('Sam B')).not.toBeChecked())
    expect(toast.error).toHaveBeenCalledWith('Sam B was not changed: Entry not found.')
    expect(screen.getByText('2 of 3 verified')).toBeInTheDocument()
  })

  it('gives up on a save with no reply, puts the box back and says so', async () => {
    const fn = vi.fn(async (_url: string, init: RequestInit) => { void init; throw new TypeError('Failed to fetch') })
    vi.stubGlobal('fetch', fn)
    render(ui())
    fireEvent.click(box('Sam B'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Sam B was not changed: could not reach the site.'))
    await waitFor(() => expect(box('Sam B')).not.toBeChecked())
    expect(fn.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal)
  })

  it('a double tap sends one request; another entry can be changed meanwhile and neither flips back', async () => {
    const { fn, settle } = heldFetch()
    render(ui())
    fireEvent.click(box('Sam B'))
    fireEvent.click(box('Sam B'))
    expect(fn).toHaveBeenCalledTimes(1)
    fireEvent.click(box('Sam A'))
    expect(fn).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(box('Sam A')).not.toBeChecked())
    settle[1](true)
    await waitFor(() => expect(box('Sam B')).toBeChecked())
    expect(box('Sam A')).not.toBeChecked()
  })

  it('"Not verified only" keeps a person with any unchecked entry, all their entries shown', () => {
    render(ui())
    fireEvent.click(screen.getByRole('switch', { name: 'Not verified only' }))
    expect(table().queryByText('Pat')).not.toBeInTheDocument()
    expect(box('Sam A')).toBeChecked()
    expect(box('Sam B')).not.toBeChecked()
  })

  it('"Not verified only" says so when every entry is verified', () => {
    render(ui([base]))
    fireEvent.click(screen.getByRole('switch', { name: 'Not verified only' }))
    expect(screen.getByText('Every entry is verified.')).toBeInTheDocument()
  })

  it('with "Not verified only" on, checking the last one offers Undo, since the row leaves', async () => {
    const { fn, settle } = heldFetch()
    const { rerender } = render(ui())
    fireEvent.click(screen.getByRole('switch', { name: 'Not verified only' }))
    fireEvent.click(box('Sam B'))
    await waitFor(() => expect(screen.getByText('Every entry is verified.')).toBeInTheDocument())
    rerender(ui([base, sam(true, true)]))
    settle[0](true)
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1))
    const [text, opts] = vi.mocked(toast.success).mock.calls[0] as unknown as [string, { action: { label: string; onClick: () => void } }]
    expect(text).toBe('Sam B verified')
    expect(opts.action.label).toBe('Undo')
    opts.action.onClick()
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2))
    expect(lastBody(fn as never)).toMatchObject({ entryId: 'ey-3', verified: false })
  })

  it('says nothing extra when the row stays in view', async () => {
    const { settle } = heldFetch()
    render(ui())
    fireEvent.click(box('Sam B'))
    settle[0](true)
    await waitFor(() => expect(box('Sam B')).not.toBeChecked()) // the props did not change in this test
    expect(toast.success).not.toHaveBeenCalled()
  })
})
