import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import type { Found, FoundPerson, Place } from '@/lib/pools/find-people'
import { FindAnyone } from '../find-anyone'

const place = (over: Partial<Place> = {}): Place => ({
  key: 'b', title: 'Bowl Buster', detail: '1 entry: Thunder', href: '/pools/b?tab=entries&person=e1', archived: false,
  openedAt: null, emailedAt: null, problem: null, ...over,
})
const person = (over: Partial<FoundPerson> = {}): FoundPerson => ({
  key: 'sam@example.com', name: 'Sam Smith', otherNames: [], email: 'sam@example.com', nameOnly: false, places: [place()], ...over,
})
const ok = (found: Partial<Found>) => ({ ok: true, json: async () => ({ people: [], more: 0, ...found }) }) as Response

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.useFakeTimers()
  fetchMock = vi.fn().mockResolvedValue(ok({ people: [person()] }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const box = () => screen.getByRole('searchbox', { name: 'Find anyone by name or email' })
const type = (value: string) => fireEvent.change(box(), { target: { value } })
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(400) })
const search = async (value: string) => { type(value); await settle() }
const asked = () => fetchMock.mock.calls.map(([url, init]) => [url, init.method, JSON.parse(init.body).q])

describe('Find anyone', () => {
  it('asks once the typing stops, not for each letter, and never puts what was typed in the address', async () => {
    render(<FindAnyone />)
    type('s'); type('sa'); type('sam')
    expect(fetchMock).not.toHaveBeenCalled()
    await settle()
    expect(asked()).toEqual([['/api/admin/people', 'POST', 'sam']])
    expect(screen.getByRole('status')).toHaveTextContent('1 person')
  })

  it('asks nothing for one letter, and clearing the box clears the list', async () => {
    render(<FindAnyone />)
    await search('s')
    expect(fetchMock).not.toHaveBeenCalled()
    await search('sam')
    expect(screen.getByText('Sam Smith')).toBeInTheDocument()
    type('')
    expect(screen.queryByText('Sam Smith')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('')
  })

  it('a person: names, email, and each pool with a link to their line there', async () => {
    fetchMock.mockResolvedValue(ok({ people: [person({
      otherNames: ['Sammy'],
      places: [
        place({ openedAt: '2026-12-15T01:00:00Z', emailedAt: '2026-12-10T01:00:00Z' }),
        place({ key: 'n', title: 'Desperation', detail: 'Player', href: '/pools/n?tab=entries&person=n1', emailedAt: '2026-12-10T01:00:00Z' }),
        place({ key: 'x', title: 'Old Pool', detail: '1 entry', href: '/pools/x', archived: true, problem: 'Their link is turned off.' }),
      ],
    })] }))
    render(<FindAnyone />)
    await search('sam')
    expect(screen.getByText('Also: Sammy')).toBeInTheDocument()
    expect(screen.getByText('sam@example.com')).toBeInTheDocument()
    const links = screen.getAllByRole('link')
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Bowl Buster', '/pools/b?tab=entries&person=e1'], ['Desperation', '/pools/n?tab=entries&person=n1'], ['Old Pool', '/pools/x'],
    ])
    const lines = links.map((a) => a.closest('li')!.textContent)
    expect(lines[0]).toMatch(/1 entry: Thunder.*Link last opened Mon, Dec 14 at 7:00 PM CT\./)
    expect(lines[1]).toMatch(/Link emailed Wed, Dec 9 at 7:00 PM CT, not opened yet\./)
    expect(lines[2]).toMatch(/Archived.*Their link is turned off\./)
  })

  it('says when someone was matched by name alone', async () => {
    fetchMock.mockResolvedValue(ok({ people: [person({ key: 'name:sam', email: null, nameOnly: true })] }))
    render(<FindAnyone />)
    await search('sam')
    expect(screen.getByText('Name only, no email')).toBeInTheDocument()
  })

  it('says nobody matches, how many more there are, and when it did not work', async () => {
    fetchMock.mockResolvedValue(ok({}))
    render(<FindAnyone />)
    await search('zz')
    expect(screen.getByRole('status')).toHaveTextContent('Nobody matches.')

    fetchMock.mockResolvedValue(ok({ people: [person()], more: 3 }))
    await search('sam')
    expect(screen.getByRole('status')).toHaveTextContent('Showing 1 of 4. Type more to narrow it down.')

    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'The search did not work just now. Try again.' }) } as Response)
    await search('sam s')
    expect(screen.getByRole('status')).toHaveTextContent('The search did not work just now. Try again.')
    expect(screen.queryByText('Sam Smith')).not.toBeInTheDocument()

    fetchMock.mockRejectedValue(new TypeError('offline'))
    await search('sam sm')
    expect(screen.getByRole('status')).toHaveTextContent('Could not reach the site. Try again.')
  })

  it('a slow answer to an older search never replaces a newer one', async () => {
    let late!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => { late = r }))
    render(<FindAnyone />)
    await search('pat')
    expect(screen.getByRole('status')).toHaveTextContent('Searching')
    await search('sam')
    await act(async () => { late(ok({ people: [person({ key: 'p', name: 'Pat Jones', email: 'pat@example.com' })] })) })
    expect(within(screen.getByRole('list', { name: 'People found' })).getByText('Sam Smith')).toBeInTheDocument()
    expect(screen.queryByText('Pat Jones')).not.toBeInTheDocument()
  })
})
