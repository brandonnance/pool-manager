import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, useLayoutEffect } from 'react'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { buildSheet, reconcileDraft, type Draft, type Sheet } from '@/lib/bowl/entry-rules'
import type { SlotPicks } from '@/lib/bowl/bracket'
import { bowlDays } from '@/lib/bowl/sheet-view'
import { SUBMIT_TIMEOUT_MS } from '@/lib/bowl/submit-view'
import { pool25, rows2025 } from '@/lib/bowl/__tests__/helpers'
import { EntrySheet } from '../entry-sheet'

const mockRefresh = vi.fn()
const mockPush = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}))

const sheet = buildSheet(pool25, 'Bowl Buster', rows2025, 0)
const s = sheet.seeds
const KEY = `bowl-draft:${sheet.slug}`
const PENDING = `bowl-pending:${sheet.slug}`
const FAILED = "Couldn't submit. Check your connection and try again."
const TAKEN = 'That entry name is taken. Pick another.'
const MAYBE_SAVED = /Your first try may have gone through: check your email for the confirmation/
const LOCK = '2026-12-12T17:00:00Z'
const bowls = bowlDays(sheet.bowls, 'America/Chicago').flatMap(d => d.games)
const TOTAL = sheet.bowls.length + 11

const fullBracket: SlotPicks = {
  R1A: s[8].id, R1B: s[7].id, R1C: s[6].id, R1D: s[5].id,
  QFA: s[1].id, QFB: s[2].id, QFC: s[3].id, QFD: s[4].id,
  SFA: s[1].id, SFB: s[2].id, F: s[1].id,
}
const full: Draft = {
  ...reconcileDraft(null, sheet),
  name: 'Pat', email: 'pat@example.com', entryName: 'Pat Picks', tiebreaker: '52',
  bowlPicks: Object.fromEntries(sheet.bowls.map(g => [g.id, g.away!.id])),
  bracket: fullBracket,
}

const save = (d: Partial<Draft>) => localStorage.setItem(KEY, JSON.stringify(d))
const save_ = Object.assign((d: Partial<Draft>) => { save_.last = d; save(d) }, { last: null as Partial<Draft> | null })
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as Draft | null
const fetchMock = () => vi.mocked(globalThis.fetch)
const reply = (status: number, body: unknown) =>
  ({ status, json: async () => (body === undefined ? Promise.reject(new SyntaxError('not JSON')) : body) }) as Response

const renderSheet = (props: Partial<React.ComponentProps<typeof EntrySheet>> = {}) =>
  render(<EntrySheet sheet={sheet} lockAt={LOCK} {...props} />)

const input = (field: string) => document.getElementById(`field-${field}`) as HTMLInputElement
const group = (id: string) => document.getElementById(id) as HTMLElement
const team = (groupId: string, name: RegExp) => within(group(groupId)).getByRole('button', { name })
const pressedCount = () => document.querySelectorAll('[aria-pressed="true"]').length

/** Press Submit and let the reply land. */
async function submit() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Submit entry' }))
  })
}

beforeEach(() => {
  localStorage.clear()
  mockRefresh.mockReset()
  mockPush.mockReset()
  vi.stubGlobal('fetch', vi.fn())
  Element.prototype.scrollIntoView = vi.fn()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('EntrySheet: the saved draft', () => {
  it('renders an empty sheet first, then the draft saved on this device, without a hydration mismatch', async () => {
    save(full)
    const html = renderToString(<EntrySheet sheet={sheet} lockAt={LOCK} />)
    const container = document.createElement('div')
    container.innerHTML = html
    document.body.appendChild(container)
    expect((container.querySelector('#field-name') as HTMLInputElement).value).toBe('')
    expect(container.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0)

    const onRecoverableError = vi.fn()
    let root: ReturnType<typeof hydrateRoot> | undefined
    await act(async () => {
      root = hydrateRoot(container, <EntrySheet sheet={sheet} lockAt={LOCK} />, { onRecoverableError })
    })
    expect((container.querySelector('#field-name') as HTMLInputElement).value).toBe('Pat')
    expect(container.querySelectorAll('[aria-pressed="true"]')).toHaveLength(TOTAL)
    expect(onRecoverableError).not.toHaveBeenCalled()
    act(() => root!.unmount())
    container.remove()
  })

  it('keeps working when storage throws, and says it could not save', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    renderSheet()
    const first = team(`bowl-${bowls[0].id}`, new RegExp(bowls[0].away!.name))
    fireEvent.click(first)
    expect(first).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/couldn't save on this device/)).toBeInTheDocument()
    expect(screen.getByText(`1 of ${TOTAL} picked`)).toBeInTheDocument()
  })

  it('tapping the picked team clears it, and aria-pressed follows', () => {
    renderSheet()
    const g = bowls[0]
    const away = team(`bowl-${g.id}`, new RegExp(g.away!.name))
    fireEvent.click(away)
    expect(away).toHaveAttribute('aria-pressed', 'true')
    expect(stored()!.bowlPicks[g.id]).toBe(g.away!.id)
    fireEvent.click(away)
    expect(away).toHaveAttribute('aria-pressed', 'false')
    expect(stored()!.bowlPicks[g.id]).toBeUndefined()
    expect(within(group(`bowl-${g.id}`)).getByText(/pick one/)).toBeInTheDocument()
  })

  it('never saves the honeypot', () => {
    renderSheet()
    fireEvent.change(document.getElementById('bowl-trap')!, { target: { value: 'spam.example' } })
    fireEvent.change(input('name'), { target: { value: 'Pat' } })
    expect(stored()!.name).toBe('Pat')
    expect(localStorage.getItem(KEY)).not.toContain('spam.example')
    expect(stored()).not.toHaveProperty('trap')
  })

  it('keeps the honeypot away from autofill, password managers, the keyboard and assistive tech', () => {
    renderSheet()
    const trap = document.getElementById('bowl-trap') as HTMLInputElement
    expect(trap.name).toBe('trap')
    expect(document.querySelector('label[for="bowl-trap"]')!.textContent).toBe('Leave this blank')
    expect(trap).toHaveAttribute('tabindex', '-1')
    expect(trap).toHaveAttribute('autocomplete', 'off')
    expect(trap).toHaveAttribute('data-1p-ignore')
    expect(trap).toHaveAttribute('data-lpignore', 'true')
    expect(trap).toHaveAttribute('data-bwignore')
    expect(trap).toHaveAttribute('data-form-type', 'other')
    expect(trap.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(document.querySelector('[name="website"], #bowl-website')).toBeNull()
  })

  it('a refreshed sheet keeps the picks that still apply, even with storage blocked', () => {
    save(full)
    const { rerender } = renderSheet()
    const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    // The first bowl got a new home team; nothing else changed.
    const changed: Sheet = {
      ...sheet,
      version: 'next',
      bowls: sheet.bowls.map(g => (g.id === bowls[0].id ? { ...g, away: { ...g.away!, id: 'new-team', name: 'New Team' } } : g)),
    }
    rerender(<EntrySheet sheet={changed} lockAt={LOCK} />)
    expect(pressedCount()).toBe(TOTAL - 1)
    expect(input('name').value).toBe('Pat')
    expect(within(group(`bowl-${bowls[0].id}`)).getByText(/pick one/)).toBeInTheDocument()
    // The next save is the reconciled draft: the dead pick is gone, everything else is kept.
    fireEvent.change(input('name'), { target: { value: 'Pat S' } })
    blocked.mockRestore()
    const { [bowls[0].id]: dropped, ...rest } = full.bowlPicks
    expect(dropped).toBeDefined()
    expect(stored()).toEqual({ ...full, name: 'Pat S', bowlPicks: rest })
  })
})

describe('EntrySheet: opened from the private link (name and email given)', () => {
  const fromLink = { name: 'Pat Link', email: 'link@example.com' }

  it("the link's name and email win over the saved draft's; its picks, entry name and tiebreaker stay; no hydration mismatch", async () => {
    save({ ...full, name: 'Typed Elsewhere', email: 'other@example.com' })
    const html = renderToString(<EntrySheet sheet={sheet} lockAt={LOCK} initial={fromLink} />)
    const container = document.createElement('div')
    container.innerHTML = html
    document.body.appendChild(container)
    const field = (f: string) => container.querySelector(`#field-${f}`) as HTMLInputElement
    expect(field('name').value).toBe('Pat Link')
    expect(field('email').value).toBe('link@example.com')

    const onRecoverableError = vi.fn()
    let root: ReturnType<typeof hydrateRoot> | undefined
    await act(async () => {
      root = hydrateRoot(container, <EntrySheet sheet={sheet} lockAt={LOCK} initial={fromLink} />, { onRecoverableError })
    })
    expect(field('name').value).toBe('Pat Link')
    expect(field('email').value).toBe('link@example.com')
    expect(field('entryName').value).toBe('Pat Picks')
    expect(field('tiebreaker').value).toBe('52')
    expect(container.querySelectorAll('[aria-pressed="true"]')).toHaveLength(TOTAL)
    expect(onRecoverableError).not.toHaveBeenCalled()
    act(() => root!.unmount())
    container.remove()
  })

  it('both fields stay editable, and the edit is what gets saved', () => {
    renderSheet({ initial: fromLink })
    fireEvent.change(input('name'), { target: { value: 'Pat L.' } })
    fireEvent.change(input('email'), { target: { value: 'new@example.com' } })
    expect(input('name').value).toBe('Pat L.')
    expect(input('email').value).toBe('new@example.com')
    expect(stored()).toMatchObject({ name: 'Pat L.', email: 'new@example.com' })
  })
})

describe('EntrySheet: fields', () => {
  it('explains a too-short entry name once the person leaves the field, not while typing', () => {
    renderSheet()
    const entry = input('entryName')
    fireEvent.change(entry, { target: { value: 'A' } })
    expect(screen.queryByText('Entry name needs 2 to 40 characters.')).not.toBeInTheDocument()
    expect(entry).not.toHaveAttribute('aria-invalid')

    fireEvent.blur(entry)
    const error = screen.getByText('Entry name needs 2 to 40 characters.')
    expect(entry).toHaveAttribute('aria-invalid', 'true')
    expect(entry.getAttribute('aria-describedby')).toContain(error.id)

    fireEvent.change(entry, { target: { value: 'AB' } })
    expect(screen.queryByText('Entry name needs 2 to 40 characters.')).not.toBeInTheDocument()
  })

  it('takes digits only for the tiebreaker, and an empty box is not filled in', () => {
    save({ ...full, tiebreaker: '' })
    renderSheet()
    const tie = input('tiebreaker')
    expect(tie).toHaveAttribute('inputmode', 'numeric')
    expect(screen.getByText(/still need: tiebreaker/)).toBeInTheDocument()
    fireEvent.change(tie, { target: { value: '5x2 pts' } })
    expect(tie.value).toBe('52')
    expect(screen.getByRole('button', { name: 'Submit entry' })).toBeInTheDocument()
    fireEvent.change(tie, { target: { value: '250' } })
    fireEvent.blur(tie)
    expect(screen.getByText('Tiebreaker must be a whole number from 0 to 200.')).toBeInTheDocument()
  })
})

describe('EntrySheet: the bracket', () => {
  it('changing a Round 1 pick clears only the later picks that relied on the old team', () => {
    save({ ...full, bracket: { ...fullBracket, QFA: s[8].id, SFA: s[8].id, F: s[8].id } })
    renderSheet()
    expect(screen.getByText('Oklahoma', { selector: '.hl-swipe' })).toBeInTheDocument()

    fireEvent.click(team('slot-R1A', /Alabama/))

    expect(stored()!.bracket).toEqual({
      R1A: s[9].id, R1B: s[7].id, R1C: s[6].id, R1D: s[5].id, QFB: s[2].id, QFC: s[3].id, QFD: s[4].id, SFB: s[2].id,
    })
    expect(within(group('slot-QFA')).queryAllByRole('button', { pressed: true })).toHaveLength(0)
    expect(team('slot-QFA', /Alabama/)).toBeInTheDocument()
    expect(team('slot-QFD', /Texas Tech/)).toHaveAttribute('aria-pressed', 'true')
    expect(within(group('slot-SFA')).getByRole('button', { name: 'Your quarterfinal pick' })).toBeDisabled()
    expect(screen.getByText('Not picked yet')).toBeInTheDocument()
  })
})

describe('EntrySheet: a tap before the saved draft loads', () => {
  it('a bracket tap lands on the saved bracket, keeping its other picks', () => {
    save(full)
    // A layout effect runs after the sheet is in the DOM but before any passive effect, so this
    // click arrives before the sheet's mount effect has loaded the saved draft: the window a
    // tap can hit while the page hydrates.
    function TapFirst() {
      useLayoutEffect(() => {
        expect(input('name').value).toBe('') // not loaded yet
        team('slot-R1A', /Alabama/).click()
      }, [])
      return null
    }
    render(<><EntrySheet sheet={sheet} lockAt={LOCK} /><TapFirst /></>)

    expect(stored()).toEqual({ ...full, bracket: { ...fullBracket, R1A: s[9].id } })
    expect(input('name').value).toBe('Pat')
    expect(team('slot-R1A', /Alabama/)).toHaveAttribute('aria-pressed', 'true')
    expect(pressedCount()).toBe(TOTAL)
  })
})

describe('EntrySheet: Submit', () => {
  it('sends one request for a double click, and reads "Submitting…" while it is out', async () => {
    save(full)
    let answer: (r: Response) => void = () => {}
    fetchMock().mockImplementation(() => new Promise<Response>(r => { answer = r }))
    renderSheet()
    const button = screen.getByRole('button', { name: 'Submit entry' })
    // Both clicks land before React re-renders the button, so only the ref can stop the second.
    act(() => {
      button.click()
      button.click()
    })
    expect(fetchMock()).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Submitting…' })).toBeDisabled()

    const [url, init] = fetchMock().mock.calls[0]
    expect(url).toBe('/api/bowl/submit')
    expect(JSON.parse(String(init!.body))).toEqual({
      slug: sheet.slug, version: sheet.version, trap: '',
      name: 'Pat', email: 'pat@example.com', entryName: 'Pat Picks', tiebreaker: '52',
      bowlPicks: full.bowlPicks, bracket: fullBracket,
    })
    await act(async () => answer(reply(200, { ok: true, entryName: 'Pat Picks', emailed: true })))
  })

  it('on success shows the done screen, keeps only name and email, and comes back to a fresh sheet', async () => {
    save(full)
    fetchMock().mockResolvedValue(reply(200, { ok: true, entryName: 'Pat Picks', emailed: true }))
    renderSheet()
    await submit()

    const heading = screen.getByRole('heading', { name: /Entry in/ })
    expect(heading).toHaveTextContent('Pat Picks')
    expect(document.activeElement).toBe(heading)
    expect(screen.getByText(/A copy of these picks and a private link are on the way to/)).toHaveTextContent('pat@example.com')
    expect(screen.getByText(/^Everyone's picks stay hidden/)).toHaveTextContent("Everyone's picks stay hidden until entries close on Sat, Dec 12 at 11:00 AM CT.")
    expect(screen.getByText(/Champion pick:/)).toHaveTextContent('Champion pick: Indiana. Tiebreaker: 52 total points.')
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(TOTAL)
    // Columns follow the list's width (at most three, each at least 16rem), rows never split, names wrap.
    expect(items[0].parentElement).toHaveClass('[columns:16rem_3]', 'gap-x-6')
    expect(items[0].parentElement!.className).not.toMatch(/min-\[700px\]:columns/)
    for (const li of items) expect(li).toHaveClass('break-inside-avoid')
    expect(items[0].parentElement!.querySelector('.truncate')).toBeNull()
    expect(localStorage.getItem(PENDING)).toBeNull()
    expect(screen.queryByRole('region', { name: 'Entry progress' })).not.toBeInTheDocument()
    expect(stored()).toEqual({ name: 'Pat', email: 'pat@example.com', entryName: '', tiebreaker: '', bowlPicks: {}, bracket: {} })

    fireEvent.click(screen.getByRole('button', { name: 'Add another entry' }))
    expect(input('name').value).toBe('Pat')
    expect(input('email').value).toBe('pat@example.com')
    expect(input('entryName').value).toBe('')
    expect(input('tiebreaker').value).toBe('')
    expect(pressedCount()).toBe(0)
    expect(window.scrollTo).toHaveBeenCalled()
    expect(screen.getByRole('region', { name: 'Entry progress' })).toBeInTheDocument()
  })

  it('says so when the confirmation email did not go out', async () => {
    save(full)
    fetchMock().mockResolvedValue(reply(200, { ok: true, entryName: 'Pat Picks', emailed: false }))
    renderSheet()
    await submit()
    expect(
      screen.getByText("Your entry is saved, but the confirmation email didn't go out. The commissioner can re-send it."),
    ).toBeInTheDocument()
    expect(screen.queryByText(/on the way to/)).not.toBeInTheDocument()
  })

  it('shows a 400\'s errors at their field and game, and moves to the first', async () => {
    save(full)
    fetchMock().mockResolvedValue(reply(400, {
      errors: [
        { code: 'missing_pick', gameId: bowls[2].id, message: `Pick a winner for ${bowls[2].name}.` },
        { code: 'entry_name', message: 'Entry name needs 2 to 40 characters.' },
      ],
    }))
    renderSheet()
    await submit()

    const entry = input('entryName')
    const fieldError = screen.getByText('Entry name needs 2 to 40 characters.')
    expect(entry).toHaveAttribute('aria-invalid', 'true')
    expect(entry.getAttribute('aria-describedby')).toContain(fieldError.id)
    expect(document.activeElement).toBe(entry)
    expect(group('field-entryName').scrollIntoView).toHaveBeenCalled()

    const gameError = screen.getByText(`Pick a winner for ${bowls[2].name}.`)
    expect(group(`bowl-${bowls[2].id}`)).toHaveAttribute('aria-describedby', gameError.id)
    expect(stored()).toEqual(full)
  })

  it('keeps the server\'s words for a taken entry name', async () => {
    save(full)
    fetchMock().mockResolvedValue(reply(409, { code: 'entry_name_taken', message: 'That entry name is taken. Pick another.' }))
    renderSheet()
    await submit()
    expect(screen.getByText('That entry name is taken. Pick another.')).toBeInTheDocument()
    expect(input('entryName')).toHaveAttribute('aria-invalid', 'true')
  })

  it('after a try that got no reply, a taken name says the first try may have gone through', async () => {
    save(full)
    fetchMock()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(reply(409, { code: 'entry_name_taken', message: 'That entry name is taken. Pick another.' }))
    renderSheet()
    await submit()
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't submit. Check your connection and try again.")
    await submit()
    expect(screen.getByText(/Your first try may have gone through: check your email for the confirmation/)).toBeInTheDocument()
    expect(document.activeElement).toBe(input('entryName'))
  })

  it('remembers a try with no answer across a reload, so a taken name after it may be that try', async () => {
    save(full)
    fetchMock().mockImplementationOnce(() => new Promise<Response>(() => {})) // the reply never comes
    const first = renderSheet()
    await submit()
    expect(localStorage.getItem(PENDING)).toBe('pat picks') // written before the request went out
    first.unmount() // the person reloads, or the tab is dropped

    fetchMock().mockResolvedValueOnce(reply(409, { code: 'entry_name_taken', message: TAKEN }))
    renderSheet()
    await submit()
    expect(screen.getByText(MAYBE_SAVED)).toBeInTheDocument()
    expect(localStorage.getItem(PENDING)).toBeNull() // shown once, then settled
  })

  it('a definite reply settles the marker, so a later taken name gets the server\'s words', async () => {
    save(full)
    fetchMock()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(reply(400, { errors: [{ code: 'entry_name', message: 'Entry name needs 2 to 40 characters.' }] }))
      .mockResolvedValueOnce(reply(409, { code: 'entry_name_taken', message: TAKEN }))
    renderSheet()
    await submit()
    expect(localStorage.getItem(PENDING)).toBe('pat picks')
    await submit()
    expect(localStorage.getItem(PENDING)).toBeNull()
    await submit()
    expect(screen.getByText(TAKEN)).toBeInTheDocument()
    expect(screen.queryByText(MAYBE_SAVED)).not.toBeInTheDocument()
  })

  it('gives up on a hung request after 30 seconds: retry message, Submit back, draft and marker kept', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      save(full)
      fetchMock().mockImplementation((_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init!.signal!.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')))
        }),
      )
      renderSheet()
      await submit()
      expect(screen.getByRole('button', { name: 'Submitting…' })).toBeDisabled()

      await act(async () => { vi.advanceTimersByTime(29_999) })
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      await act(async () => { vi.advanceTimersByTime(1) })

      expect(screen.getByRole('alert')).toHaveTextContent(FAILED)
      expect(screen.getByRole('button', { name: 'Submit entry' })).toBeEnabled()
      expect(stored()).toEqual(full)
      expect(pressedCount()).toBe(TOTAL)
      expect(localStorage.getItem(PENDING)).toBe('pat picks')
    } finally {
      vi.useRealTimers()
    }
  })

  it('moves focus to the banner after a failed, refused or stale reply, and to the field after a taken name', async () => {
    save(full)
    const stale = 'The sheet changed since you opened it. Reload to see the latest games.'
    fetchMock()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(reply(409, { code: 'entries_closed', message: 'Entries are closed.' }))
      .mockResolvedValueOnce(reply(400, { errors: [{ code: 'stale_sheet', message: stale }] }))
      .mockResolvedValueOnce(reply(409, { code: 'entry_name_taken', message: TAKEN }))
    renderSheet()

    for (const message of [FAILED, 'Entries are closed.', stale]) {
      await submit()
      const banner = screen.getByRole('alert')
      expect(banner).toHaveTextContent(message)
      expect(banner.closest('[tabindex="-1"]')).not.toBeNull()
      expect(document.activeElement).toBe(banner.closest('[tabindex="-1"]'))
    }
    await submit()
    expect(document.activeElement).toBe(input('entryName'))
  })

  it('does not take focus when the entry goes through (the done screen focuses its heading)', async () => {
    save(full)
    fetchMock().mockResolvedValue(reply(200, { ok: true, entryName: 'Pat Picks', emailed: true }))
    renderSheet()
    await submit()
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: /Entry in/ }))
  })

  describe('a reply that lands after the page was left', () => {
    /** Unmount with the request out; the request is not aborted. Returns the way to answer it. */
    async function leaveMidRequest() {
      save(full)
      let answer: (r: Response) => void = () => {}
      let fail: (e: Error) => void = () => {}
      fetchMock().mockImplementation(() => new Promise<Response>((res, rej) => { answer = res; fail = rej }))
      const { unmount } = renderSheet()
      await submit()
      const signal = fetchMock().mock.calls[0][1]!.signal!
      unmount()
      return { signal, answer: (r: Response) => act(async () => answer(r)), fail: (e: Error) => act(async () => fail(e)) }
    }

    it('clears the 30-second limit with the page, and does not abort the request', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        const { signal } = await leaveMidRequest()
        await act(async () => { vi.advanceTimersByTime(SUBMIT_TIMEOUT_MS + 1) })
        expect(signal.aborted).toBe(false)
      } finally {
        vi.useRealTimers()
      }
    })

    it('a 200 still leaves the device as a finished entry: only name and email kept, marker cleared', async () => {
      const { answer } = await leaveMidRequest()
      expect(localStorage.getItem(PENDING)).toBe('pat picks')
      await answer(reply(200, { ok: true, entryName: 'Pat Picks', emailed: true }))
      expect(stored()).toEqual({ name: 'Pat', email: 'pat@example.com', entryName: '', tiebreaker: '', bowlPicks: {}, bracket: {} })
      expect(localStorage.getItem(PENDING)).toBeNull()
    })

    it('a taken name clears the marker and keeps the picks', async () => {
      const { answer } = await leaveMidRequest()
      await answer(reply(409, { code: 'entry_name_taken', message: TAKEN }))
      expect(localStorage.getItem(PENDING)).toBeNull()
      expect(stored()).toEqual(full)
    })

    it('a network failure keeps the marker, so a later taken name can say the first try may have gone through', async () => {
      const { fail } = await leaveMidRequest()
      await fail(new TypeError('Failed to fetch'))
      expect(localStorage.getItem(PENDING)).toBe('pat picks')
      expect(stored()).toEqual(full)
    })
  })

  it('a stale sheet shows a banner with Reload and leaves the draft alone', async () => {
    save(full)
    const message = 'The sheet changed since you opened it. Reload to see the latest games. Your picks are saved on this device.'
    fetchMock().mockResolvedValue(reply(400, { errors: [{ code: 'stale_sheet', message }] }))
    const { rerender } = renderSheet()
    await submit()

    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(stored()).toEqual(full)
    expect(pressedCount()).toBe(TOTAL)
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Reload' }))
    expect(mockRefresh).toHaveBeenCalledTimes(1)

    // The refreshed sheet arrives: the banner goes, the picks stay.
    rerender(<EntrySheet sheet={{ ...sheet, version: 'next' }} lockAt={LOCK} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(pressedCount()).toBe(TOTAL)
  })

  it('a network failure or server error shows the retry message and leaves the draft alone', async () => {
    save(full)
    fetchMock()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(reply(500, { message: 'Something went wrong. Try again.' }))
      .mockResolvedValueOnce(reply(502, undefined))
    renderSheet()
    for (let i = 0; i < 3; i++) {
      await submit()
      expect(screen.getByRole('alert')).toHaveTextContent("Couldn't submit. Check your connection and try again.")
      expect(stored()).toEqual(full)
      expect(pressedCount()).toBe(TOTAL)
    }
  })

  it('a honeypot refusal shows its message in the banner, keeps the picks and clears the marker; no done screen', async () => {
    save(full)
    const message = "That didn't go through. Reload the page and try again."
    fetchMock().mockResolvedValue(reply(400, { error: 'blocked', message }))
    renderSheet()
    fireEvent.change(document.getElementById('bowl-trap')!, { target: { value: 'filled by autofill' } })
    await submit()

    expect(JSON.parse(String(fetchMock().mock.calls[0][1]!.body))).toMatchObject({ trap: 'filled by autofill' })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(message)
    expect(screen.getByRole('region', { name: 'Entry progress' })).toContainElement(alert)
    expect(screen.queryByRole('heading', { name: /Entry in/ })).not.toBeInTheDocument()
    expect(stored()).toEqual(full)
    expect(pressedCount()).toBe(TOTAL)
    expect(localStorage.getItem(PENDING)).toBeNull()
  })

  it('a 429 shows the server\'s message above the bar', async () => {
    save(full)
    fetchMock().mockResolvedValue(reply(429, { message: 'Too many tries. Wait a bit and try again.' }))
    renderSheet()
    await submit()
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Too many tries. Wait a bit and try again.')
    expect(screen.getByRole('region', { name: 'Entry progress' })).toContainElement(alert)
    expect(stored()).toEqual(full)
  })
})

describe('EntrySheet: the way back to my entries', () => {
  const entriesHref = `/bowls/${sheet.slug}/e/${'a'.repeat(48)}`

  it('the done screen links to the entries page when the sheet was given one, next to Add another entry', async () => {
    save(full)
    fetchMock().mockResolvedValue(reply(200, { ok: true, entryName: 'Pat Picks', emailed: true }))
    renderSheet({ entriesHref })
    await submit()
    const link = screen.getByRole('link', { name: 'See all your entries' })
    expect(link).toHaveAttribute('href', entriesHref)
    expect(link.className).toMatch(/\bh-11\b/) // 44px under md, like the Button beside it
    expect(link.parentElement).toBe(screen.getByRole('button', { name: 'Add another entry' }).parentElement)
    // Plain navigation, not a cached client transition: the entries page loads fresh from the server.
    expect(link.tagName).toBe('A')
    expect(JSON.stringify(fetchMock().mock.calls)).not.toContain('a'.repeat(48))
    expect(localStorage.getItem(KEY)).not.toContain('a'.repeat(48))
  })

  it('the public sheet\'s done screen has no such link', async () => {
    save(full)
    fetchMock().mockResolvedValue(reply(200, { ok: true, entryName: 'Pat Picks', emailed: true }))
    renderSheet()
    await submit()
    expect(screen.getByRole('button', { name: 'Add another entry' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'See all your entries' })).not.toBeInTheDocument()
  })
})

describe('EntrySheet: edit mode', () => {
  const ENTRIES = '/bowls/bowl-buster-test/e/tok-secret'
  const initial = { ...full, name: 'Pat Sample', email: 'pat@example.com' }
  const editProps = { edit: { entryId: 'ey-1', token: 'tok-secret' }, entriesHref: ENTRIES, initial }
  const save = async () => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    })
  }

  it('shows who the entry is for as text, with no name, email or honeypot input', () => {
    renderSheet(editProps)
    expect(screen.getByText('Entry for Pat Sample')).toBeInTheDocument()
    expect(screen.queryByLabelText(/^Your name/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/^Email/)).not.toBeInTheDocument()
    expect(document.getElementById('bowl-trap')).toBeNull()
    expect(input('entryName').value).toBe('Pat Picks')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit entry' })).not.toBeInTheDocument()
  })

  it('a complete edit reads "ready to save" beside Save changes; the public sheet still reads "ready to submit"', () => {
    const { unmount } = renderSheet(editProps)
    expect(screen.getByRole('region', { name: 'Entry progress' })).toHaveTextContent(/ready to save/)
    expect(screen.queryByText(/ready to submit/)).not.toBeInTheDocument()
    unmount()
    renderSheet({ initial })
    expect(screen.getByRole('region', { name: 'Entry progress' })).toHaveTextContent(/ready to submit/)
  })

  it('does not claim the edit is kept on this device, and the public sheet still does', () => {
    const { unmount } = renderSheet(editProps)
    expect(screen.queryByText(/on this device/)).not.toBeInTheDocument()
    unmount()
    renderSheet()
    expect(screen.getByText(/saved on this device/)).toBeInTheDocument()
  })

  it('posts the edit to the entry route, and writes nothing to this device', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    save_(full)
    setItem.mockClear()
    fetchMock().mockResolvedValue(reply(200, { ok: true }))
    renderSheet(editProps)
    fireEvent.change(input('tiebreaker'), { target: { value: '48' } })
    await save()

    expect(fetchMock()).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock().mock.calls[0]
    expect(url).toBe('/api/bowl/entry')
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      slug: sheet.slug, token: 'tok-secret', entryId: 'ey-1', action: 'edit',
      entryName: 'Pat Picks', tiebreaker: '48', bowlPicks: full.bowlPicks, bracket: fullBracket, version: sheet.version,
    })
    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.getItem(PENDING)).toBeNull()
    expect(stored()).toEqual(save_.last) // the public draft is untouched
  })

  it('goes back to the entries and refreshes on success, with no done screen', async () => {
    fetchMock().mockResolvedValue(reply(200, { ok: true }))
    renderSheet(editProps)
    await save()
    expect(mockPush).toHaveBeenCalledWith(ENTRIES)
    expect(mockRefresh).toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: /Entry in/ })).not.toBeInTheDocument()
  })

  it('puts a taken entry name on the entry-name field', async () => {
    fetchMock().mockResolvedValue(reply(409, { code: 'entry_name_taken', message: TAKEN }))
    renderSheet(editProps)
    await save()
    expect(screen.getByText(TAKEN)).toBeInTheDocument()
    expect(input('entryName')).toHaveAccessibleDescription(TAKEN)
    expect(mockPush).not.toHaveBeenCalled()
  })
})
