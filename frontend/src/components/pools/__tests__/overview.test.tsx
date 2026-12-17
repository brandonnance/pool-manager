import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Figures, NeedsYou, ShareLink, TopList } from '../overview'
import type { Need } from '@/lib/pools/needs-you'

afterEach(() => { vi.restoreAllMocks() })

describe('NeedsYou', () => {
  const needs: Need[] = [
    { text: '2 people are not verified.', action: 'See who', tab: 'entries', only: 'unverified' },
    { text: 'ESPN changed 1 game.', action: 'Review', tab: 'games' },
  ]
  it('has a button on each line that says which line it is for', async () => {
    const onGo = vi.fn()
    render(<NeedsYou needs={needs} onGo={onGo} />)
    await userEvent.click(screen.getByRole('button', { name: 'See who: 2 people are not verified.' }))
    expect(onGo).toHaveBeenCalledWith(needs[0])
  })
  it('says so when there is nothing', () => {
    render(<NeedsYou needs={[]} onGo={vi.fn()} />)
    expect(screen.getByText('Nothing needs you right now.')).toBeInTheDocument()
  })
})

describe('TopList', () => {
  const rows = Array.from({ length: 7 }, (_, i) => ({ key: `k${i}`, place: String(i + 1), name: `Player ${i + 1}`, value: 70 - i }))
  const names = () => within(screen.getByRole('region', { name: 'Standings' })).getAllByRole('listitem').map((li) => li.textContent)

  it('shows the first five and opens to everyone', async () => {
    render(<TopList title="Standings" rows={rows} empty="None yet." />)
    expect(names()).toHaveLength(5)
    expect(names()[0]).toBe('1Player 170')
    await userEvent.click(screen.getByRole('button', { name: 'Show all 7' }))
    expect(names()).toHaveLength(7)
    await userEvent.click(screen.getByRole('button', { name: 'Show the top 5' }))
    expect(names()).toHaveLength(5)
  })
  it('has no button when everyone fits', () => {
    render(<TopList title="Standings" rows={rows.slice(0, 5)} empty="None yet." />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
  it('says what it is waiting for when it is empty', () => {
    render(<TopList title="Standings" rows={[]} empty="Standings start with the first game." />)
    expect(screen.getByText('Standings start with the first game.')).toBeInTheDocument()
  })
})

describe('ShareLink', () => {
  it('opens the page in a new tab and copies its full address', async () => {
    const user = userEvent.setup()
    render(<ShareLink path="/view/office">Everyone sees the grid here.</ShareLink>)
    expect(screen.getByText('/view/office')).toBeInTheDocument()
    const open = screen.getByRole('link', { name: 'Open' })
    expect(open).toHaveAttribute('href', '/view/office')
    expect(open).toHaveAttribute('target', '_blank')
    await user.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/view/office`)
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })
  it('says there is none', () => {
    render(<ShareLink path={null}>Everyone sees the grid here.</ShareLink>)
    expect(screen.getByText('This pool has no share link yet.')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

describe('Figures', () => {
  it('pairs each number with what it counts', () => {
    render(<Figures figures={[[71, 'Squares taken'], [66, 'Verified'], [0, 'Games final']]} />)
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual(['Squares taken', 'Verified', 'Games final'])
    expect(screen.getAllByRole('definition').map((d) => d.textContent)).toEqual(['71', '66', '0'])
  })
})
