import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { pool25, rows2025 } from '@/lib/bowl/__tests__/helpers'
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
    id: 'en-1', name: 'Pat', email: 'pat@example.com', active: true, entryCount: 1, entries: [{ id: 'ey-1', entryName: 'Pat Picks' }],
    confirmation_sent_at: null, confirmation_error: 'Mailbox unavailable', created_at: '2026-12-06T10:00:00.000Z',
  }

  it('a tap opens the reason and leaves it open (a phone sends a mouse-enter just before the click)', () => {
    render(<BowlEntrantsCard bowlPoolId="bp-1" entryCount={1} entrants={[entrant]} />)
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

describe('BowlEntrantsCard: fixing people and entries', () => {
  const pat = {
    id: 'en-1', name: 'Pat', email: 'pat@example.com', active: true, entryCount: 1, entries: [{ id: 'ey-1', entryName: 'Pat Picks' }],
    confirmation_sent_at: '2026-12-06T10:00:00.000Z', confirmation_error: null, created_at: '2026-12-06T10:00:00.000Z',
  }
  const two = { ...pat, id: 'en-2', name: 'Sam', email: 'sam@example.com', entryCount: 2, entries: [{ id: 'ey-2', entryName: 'Sam A' }, { id: 'ey-3', entryName: 'Sam B' }] }
  const off = { ...pat, id: 'en-3', name: 'Lee', email: 'lee@example.com', active: false }
  const card = (entrants = [pat, two, off]) => render(<BowlEntrantsCard bowlPoolId="bp-1" entryCount={4} entrants={entrants} />)
  const dlg = () => screen.getByRole('dialog')
  afterEach(() => { vi.unstubAllGlobals() })

  it('has no line about Wednesday', () => {
    const { container } = card()
    expect(container.textContent).not.toMatch(/Wednesday/)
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
