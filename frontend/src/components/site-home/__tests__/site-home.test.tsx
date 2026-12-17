import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SiteHome as Home } from '@/lib/data/site-home'
import { SiteHome } from '../site-home'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))

const NOW = '2026-12-17T18:00:00Z'
beforeEach(() => { vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date'] }) })
afterEach(() => { vi.useRealTimers() })

const squares = {
  id: 's', name: 'CFP Squares', type: 'squares', status: 'open', step: 'accepting' as const, figures: '71 of 100 squares filled',
  next: { at: '2026-12-19T01:00:00Z', text: 'First game: Indiana at BYU' }, runBy: ['you', 'Drew'], publicPath: '/view/cfp',
}
const home = (over: Partial<Home> = {}): Home => ({
  needs: [
    { poolId: 's', poolName: 'CFP Squares', text: 'The numbers are not locked. First game:', at: '2026-12-19T01:00:00Z', action: 'Open the pool', href: '/pools/s', urgent: true },
    { poolId: 'b', poolName: 'Bowl Buster', text: '7 entries are not verified.', at: null, action: 'See who', href: '/pools/b?tab=entries&show=unverified', urgent: false },
  ],
  moments: [
    { poolId: 'n', poolName: 'Desperation', at: '2026-12-18T01:15:00Z', text: 'Week 15 starts' },
    { poolId: 's', poolName: 'CFP Squares', at: '2026-12-19T01:00:00Z', text: 'First game: Indiana at BYU' },
    { poolId: 'n', poolName: 'Desperation', at: '2026-12-20T18:00:00Z', text: 'Week 15 picks lock' },
  ],
  orgs: [
    { id: 'o1', name: 'Drewsbracket', admins: ['you', 'Drew'], pools: [squares], archived: [{ id: 'old', name: 'SB Squares' }] },
    { id: 'o2', name: 'TestOrg', admins: ['you'], pools: [], archived: [] },
  ],
  scores: [{ poolId: 'b', poolName: 'Bowl Buster', at: '2026-12-17T17:24:00Z', problem: false }],
  unsentEmails: 0,
  changes: [{ id: 'h1', at: '2026-12-17T14:14:00Z', who: 'Drew', whoId: 'drew', text: 'locked the numbers', place: 'CFP Squares', poolId: 's' }],
  ...over,
})
const show = (over: Partial<Home> = {}) => render(<SiteHome home={home(over)} now={NOW} />)
const section = (name: string) => within(screen.getByRole('region', { name }))

describe('the super admin home page', () => {
  it('counts what needs you, and says all clear when nothing does', () => {
    const { unmount } = show()
    expect(screen.getByText('2 things need you. 1 pool running in 2 organizations.')).toBeInTheDocument()
    unmount()
    show({ needs: [] })
    expect(screen.getByText(/^All clear\./)).toBeInTheDocument()
    expect(section('Needs you').getByText('Nothing needs you right now.')).toBeInTheDocument()
  })

  it('each line names its pool, shows its time in the viewer\'s own zone, and links to the right place', () => {
    show()
    const lines = section('Needs you').getAllByRole('listitem')
    expect(lines[0]).toHaveTextContent('CFP Squares')
    expect(lines[0]).toHaveTextContent('The numbers are not locked. First game: Fri, Dec 18 at 7:00 PM CT.')
    expect(within(lines[0]).getByText('Urgent:')).toHaveClass('sr-only')
    expect(within(lines[1]).getByRole('link', { name: 'See who: Bowl Buster. 7 entries are not verified.' }))
      .toHaveAttribute('href', '/pools/b?tab=entries&show=unverified')
  })

  it('shows the latest changes: who, what, where and when, and the way to all of them', () => {
    const { unmount } = show()
    const [line] = section('Latest changes').getAllByRole('listitem')
    expect(line).toHaveTextContent('Drew locked the numbers')
    expect(line).toHaveTextContent('CFP Squares, Thu, Dec 17 at 8:14 AM CT')
    expect(within(line).getByRole('link', { name: 'CFP Squares' })).toHaveAttribute('href', '/pools/s')
    expect(section('Latest changes').getByRole('link', { name: 'See all changes' })).toHaveAttribute('href', '/admin/history')
    unmount()
    show({ changes: [] }).unmount()
    show({ changes: null })
    expect(section('Latest changes').getByText('The changes could not be read just now.')).toBeInTheDocument()
  })

  it('has the search for anyone', () => {
    show()
    expect(section('Find anyone').getByRole('searchbox', { name: 'Find anyone by name or email' })).toHaveValue('')
    // One column on a phone, in this order: the search is never below the list of pools
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Needs you', 'Coming up', 'Find anyone', 'Pools', 'Latest changes', 'Is it working?'])
  })

  it('says today, tomorrow, then the date', () => {
    show()
    expect(section('Coming up').getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Today7:15 PM CTWeek 15 startsDesperation',
      'Tomorrow7:00 PM CTFirst game: Indiana at BYUCFP Squares',
      'Sun, Dec 2012:00 PM CTWeek 15 picks lockDesperation',
    ])
  })

  it('a pool row: its figures, what is next, who runs it and its step', () => {
    show()
    const org = section('Drewsbracket')
    expect(org.getByText('Admins: you, Drew')).toBeInTheDocument()
    expect(org.getByRole('link', { name: 'CFP Squares' })).toHaveAttribute('href', '/pools/s')
    expect(org.getByText('71 of 100 squares filled')).toBeInTheDocument()
    expect(org.getByText('Run by you and Drew')).toBeInTheDocument()
    expect(org.getByText('Accepting entries')).toBeInTheDocument()
    expect(org.getByRole('link', { name: 'People in Drewsbracket' })).toHaveAttribute('href', '/orgs/o1/members')
    expect(section('TestOrg').getByText('No pools yet.')).toBeInTheDocument()
  })

  it('Manage opens the public page and delete; archive only once the pool is finished', async () => {
    const { unmount } = show()
    const manage = screen.getByRole('button', { name: 'Manage CFP Squares' })
    expect(manage).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'See the public page' })).toBeNull()
    await userEvent.click(manage)
    expect(manage).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'See the public page' })).toHaveAttribute('href', '/view/cfp')
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rename CFP Squares' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Move CFP Squares to another organization' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Archive/ })).toBeNull()
    unmount()
    show({ orgs: [{ ...home().orgs[0], pools: [{ ...squares, status: 'completed', step: 'finished' }] }] })
    await userEvent.click(screen.getByRole('button', { name: 'Manage CFP Squares' }))
    expect(screen.getByRole('button', { name: 'Archive CFP Squares' })).toHaveTextContent('Archive')
  })

  it('folds archived pools away, each a link', () => {
    show()
    expect(screen.getByText('1 archived pool')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'SB Squares', hidden: true })).toHaveAttribute('href', '/pools/old')
  })

  it('says whether scores and emails work, in words', () => {
    const { unmount } = show()
    expect(screen.getByRole('region', { name: 'Is it working?' })).toHaveTextContent('Bowl Buster: checked Thu 11:24 AM CT')
    expect(section('Is it working?').getByText('Every email went out.')).toBeInTheDocument()
    expect(section('Is it working?').queryByText('Problem')).toBeNull()
    unmount()
    show({ scores: [{ poolId: 'b', poolName: 'Bowl Buster', at: null, problem: true }], unsentEmails: 4 })
    expect(section('Is it working?').getByText('Bowl Buster: the last check failed')).toBeInTheDocument()
    expect(section('Is it working?').getByText('4 emails did not go out.')).toBeInTheDocument()
    expect(section('Is it working?').getAllByText('Problem')).toHaveLength(2)
  })

  it('a pool that could not be read says so on its row', () => {
    show({ orgs: [{ ...home().orgs[0], pools: [{ ...squares, figures: null, next: null }] }] })
    expect(screen.getByText('Could not be read just now.')).toBeInTheDocument()
  })
})
