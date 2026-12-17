import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PoolTabs, usePoolTab, useShow } from '../pool-tabs'

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }))

beforeEach(() => { window.history.replaceState(null, '', '/pools/p1') })

function Page({ games = 0 }: { games?: number }) {
  const { tab, setTab } = usePoolTab()
  return (
    <PoolTabs tab={tab} onTab={setTab} header={<h1>Office pool</h1>} tabs={[
      { key: 'overview', label: 'Overview', content: <button onClick={() => setTab('games')}>See games</button> },
      { key: 'entries', label: 'Grid', content: <input aria-label="Search names" /> },
      { key: 'games', label: 'Games', count: games, content: <p>The games</p> },
      { key: 'settings', label: 'Settings', content: <p>The rules</p> },
    ]} />
  )
}
const tab = (name: RegExp) => screen.getByRole('tab', { name })

describe('PoolTabs', () => {
  it('opens on Overview, under the header', () => {
    render(<Page />)
    expect(screen.getByRole('heading', { name: 'Office pool' })).toBeInTheDocument()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'Grid', 'Games', 'Settings'])
    expect(tab(/Overview/)).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('The games')).not.toBeVisible()
  })

  it('shows one panel at a time and keeps the tab in the address', async () => {
    render(<Page />)
    await userEvent.click(tab(/Games/))
    expect(screen.getByText('The games')).toBeVisible()
    expect(screen.getByRole('button', { name: 'See games', hidden: true })).not.toBeVisible()
    expect(window.location.search).toBe('?tab=games')
    await userEvent.click(tab(/Overview/))
    expect(window.location.search).toBe('')
  })

  it('keeps the rest of the address', async () => {
    window.history.replaceState(null, '', '/pools/p1?from=mail#top')
    render(<Page />)
    await userEvent.click(tab(/Settings/))
    expect(window.location.href).toMatch(/\/pools\/p1\?from=mail&tab=settings#top$/)
  })

  it('opens on the tab in the address, and on Overview for one it does not know', () => {
    window.history.replaceState(null, '', '/pools/p1?tab=settings')
    const { unmount } = render(<Page />)
    expect(screen.getByText('The rules')).toBeVisible()
    unmount()
    window.history.replaceState(null, '', '/pools/p1?tab=nonsense')
    render(<Page />)
    expect(tab(/Overview/)).toHaveAttribute('aria-selected', 'true')
  })

  it('keeps what was typed on a tab', async () => {
    render(<Page />)
    await userEvent.click(tab(/Grid/))
    await userEvent.type(screen.getByLabelText('Search names'), 'ann')
    await userEvent.click(tab(/Games/))
    await userEvent.click(tab(/Grid/))
    expect(screen.getByLabelText('Search names')).toHaveValue('ann')
  })

  it('shows a number on a tab only when something waits there', () => {
    const { rerender } = render(<Page games={2} />)
    expect(within(tab(/Games/)).getByText('2')).toBeInTheDocument()
    rerender(<Page games={0} />)
    expect(tab(/Games/)).toHaveTextContent(/^Games$/)
  })

  it('moves the keyboard to the panel a button on another tab opened', async () => {
    render(<Page />)
    await userEvent.click(screen.getByRole('button', { name: 'See games' }))
    expect(screen.getByRole('tabpanel', { name: /Games/ })).toHaveFocus()
  })
})

describe('a link that asks for a filter (`show`) or a person (`person`)', () => {
  function List() {
    const { setTab, show } = usePoolTab()
    const [only, setOnly] = useState('everyone')
    useShow(show, ({ only: filter, person }) => setOnly(person ? `person ${person}` : filter!))
    return <><p>Showing {only}</p><button onClick={() => setTab('games')}>Games</button></>
  }
  it('turns the filter on once, and drops it from the address with the next change of tab', async () => {
    window.history.replaceState(null, '', '/pools/p1?tab=entries&show=unverified')
    render(<List />)
    expect(screen.getByText('Showing unverified')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Games' }))
    expect(window.location.search).toBe('?tab=games')
  })
  it('shows one person, by the id in the address, until the next change of tab', async () => {
    window.history.replaceState(null, '', '/pools/p1?tab=entries&person=e1')
    render(<List />)
    expect(screen.getByText('Showing person e1')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Games' }))
    expect(window.location.search).toBe('?tab=games')
  })
  it('ignores a filter it does not know', () => {
    window.history.replaceState(null, '', '/pools/p1?tab=entries&show=nonsense')
    render(<List />)
    expect(screen.getByText('Showing everyone')).toBeInTheDocument()
  })
})
