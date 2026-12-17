import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { HistoryLine } from '@/lib/history/lines'
import { HistoryFilters } from '../history-filters'
import { HistoryList } from '../history-list'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

const line = (over: Partial<HistoryLine> = {}): HistoryLine => ({
  id: 'h1', at: '2026-12-17T14:14:00Z', who: 'Drew', whoId: 'drew', text: 'marked 1 square verified: Pat Jones', place: '2026 CFP Squares', poolId: 's',
  details: [{ item: 'Pat Jones, row 3, column 5', field: 'Verified', from: 'No', to: 'Yes' }], ...over,
})

describe('the list of changes', () => {
  it('groups by the viewer\'s own day, newest first, with who, what, where and when', () => {
    render(<HistoryList lines={[line(), line({ id: 'h2', at: '2026-12-17T04:30:00Z', who: 'Derek', text: 'turned off 1 private link: Sam', place: 'NFL Desperation', poolId: null })]} />)
    // 4:30 AM UTC on the 17th is still the evening of the 16th in Central, where the tests run
    const days = screen.getAllByRole('region')
    expect(days.map((d) => d.getAttribute('aria-label'))).toEqual(['Thursday, Dec 17', 'Wednesday, Dec 16'])
    expect(days[0]).toHaveTextContent('Drew marked 1 square verified: Pat Jones')
    expect(within(days[0]).getByRole('link', { name: '2026 CFP Squares' })).toHaveAttribute('href', '/pools/s')
    expect(days[0]).toHaveTextContent('8:14 AM CT')
    expect(days[1]).toHaveTextContent('NFL Desperation')
    expect(within(days[1]).queryByRole('link')).toBeNull()
  })

  it('opens to show the old and the new value', async () => {
    render(<HistoryList lines={[line()]} />)
    const more = screen.getByText('What changed')
    expect(more.closest('details')).not.toHaveAttribute('open')
    await userEvent.click(more)
    const values = screen.getByText(/Pat Jones, row 3/).closest('li')!
    expect(values).toHaveTextContent('Pat Jones, row 3, column 5 Verified: Yes (was No)')
  })

  it('has nothing to open on a line with nothing under it', () => {
    render(<HistoryList lines={[line({ details: [] })]} />)
    expect(screen.queryByText('What changed')).toBeNull()
  })
})

describe('narrowing it down', () => {
  const pools = [{ id: 's', name: '2026 CFP Squares' }, { id: 'b', name: 'Bowl Buster' }]
  const people = [{ id: 'drew', name: 'Drew' }]

  it('goes to one pool or one person, keeps the other choice, and starts from the first page', async () => {
    render(<HistoryFilters pools={pools} people={people} poolId="s" />)
    const choose = async (list: string, name: string) => {
      await userEvent.click(screen.getByRole('combobox', { name: list }))
      await userEvent.click(await screen.findByRole('option', { name }))
    }
    expect(screen.getByRole('combobox', { name: 'Pool' })).toHaveTextContent('2026 CFP Squares')
    expect(screen.getByRole('combobox', { name: 'Who' })).toHaveTextContent('Everyone')
    await choose('Who', 'Drew')
    expect(push).toHaveBeenLastCalledWith('/admin/history?pool=s&person=drew')
    await choose('Pool', 'Every pool')
    expect(push).toHaveBeenLastCalledWith('/admin/history')
  })
})
