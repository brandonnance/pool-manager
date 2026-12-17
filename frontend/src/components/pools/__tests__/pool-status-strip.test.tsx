import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { StatusView } from '@/lib/pools/status-view'
import { PoolStatusStrip } from '../pool-status-strip'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

/** What the browser client was asked to write, and what it answers. */
const db = vi.hoisted(() => ({ writes: [] as unknown[], answer: { data: [{ id: 'p1' }] as unknown[], error: null as { message: string } | null } }))
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: (table: string) => {
      const b = {
        update: (patch: object) => { db.writes.push({ table, patch }); return b },
        eq: () => b, not: () => b,
        select: async () => db.answer,
        then: (done: (v: unknown) => unknown) => Promise.resolve(db.answer).then(done),
      }
      return b
    },
  }),
}))

const fetchMock = vi.fn()
const reply = (status: number, body: object) => ({ ok: status < 400, status, json: async () => body })
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockResolvedValue(reply(200, { success: true }))
  db.writes.length = 0
  db.answer = { data: [{ id: 'p1' }], error: null }
})

const view = (over: Partial<StatusView> = {}): StatusView =>
  ({ step: 'accepting', now: ['24 entries are in.'], next: ['It locks by itself: ', { at: '2026-12-12T17:00:00Z' }, '.'], blockers: [], main: null, alt: null, ...over })
const show = (v: StatusView, poolType = 'bowl_buster') =>
  render(<PoolStatusStrip step={v.step} manage={{ view: v, target: { poolId: 'p1', poolType, typeId: 't1' } }} />)
const sent = () => fetchMock.mock.calls.map(([url, init]) => [url, JSON.parse(init.body)])
const press = async (button: string, confirm = button) => {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: button }))
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: confirm }))
}

describe('PoolStatusStrip', () => {
  it('shows the four steps and marks the one the pool is in', () => {
    show(view())
    const steps = within(screen.getByRole('list', { name: 'Pool status' })).getAllByRole('listitem')
    expect(steps.map((s) => s.textContent)).toEqual(['Setting up', 'Accepting entries', 'In progress', 'Finished'])
    expect(steps.map((s) => s.getAttribute('aria-current'))).toEqual([null, 'step', null, null])
  })

  it('a member sees the steps and nothing else', () => {
    render(<PoolStatusStrip step="playing" />)
    expect(screen.getByText('In progress').closest('li')).toHaveAttribute('aria-current', 'step')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('says where things stand and when it moves on, in the viewer\'s own time', () => {
    show(view())
    expect(screen.getByText('24 entries are in.')).toBeInTheDocument()
    expect(screen.getByText(/It locks by itself/)).toHaveTextContent('It locks by itself: Sat, Dec 12 at 11:00 AM CT.')
  })

  it('lists what has to happen first, with the button off', () => {
    show(view({ step: 'setup', blockers: ['Confirm the 12 playoff seeds.'], main: { kind: 'open', label: 'Open entries', confirm: 'x', disabled: true } }))
    expect(within(screen.getByRole('list', { name: 'Before you can go on' })).getByText('Confirm the 12 playoff seeds.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open entries' })).toBeDisabled()
  })

  it('asks first, and does nothing when the answer is no', async () => {
    show(view({ alt: { kind: 'close', label: 'Close entries', confirm: 'Nobody new can enter.' } }))
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Close entries' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Close entries?' })
    expect(dialog).toHaveTextContent('Nobody new can enter.')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['bowl_buster', 'open', '/api/bowl/settings', { bowlPoolId: 't1', action: 'open_entries' }],
    ['bowl_buster', 'close', '/api/bowl/settings', { bowlPoolId: 't1', action: 'close_entries' }],
    ['bowl_buster', 'finish', '/api/bowl/settings', { bowlPoolId: 't1', action: 'finish_pool' }],
    ['nfl_desperation', 'open', '/api/desperation/settings', { ndPoolId: 't1', pool_status: 'open' }],
    ['nfl_desperation', 'reopen', '/api/desperation/settings', { ndPoolId: 't1', self_join_enabled: true }],
    ['nfl_desperation', 'close', '/api/desperation/settings', { ndPoolId: 't1', self_join_enabled: false }],
    ['nfl_desperation', 'finish', '/api/desperation/settings', { ndPoolId: 't1', pool_status: 'completed' }],
    ['march_madness', 'draw', '/api/madness/draw', { mmPoolId: 't1' }],
  ] as const)('%s %s goes to its own route', async (type, kind, url, body) => {
    show(view({ main: { kind, label: 'Do it', confirm: 'Sure?' } }), type)
    await press('Do it')
    await waitFor(() => expect(sent()).toEqual([[url, body]]))
    expect(refresh).toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })

  it.each(['squares', 'march_madness', 'golf'])('%s finishes by its own status', async (type) => {
    show(view({ main: { kind: 'finish', label: 'Finish the pool', confirm: 'Sure?' } }), type)
    await press('Finish the pool')
    await waitFor(() => expect(db.writes).toEqual([{ table: 'pools', patch: { status: 'completed' } }]))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('locking the numbers draws them once', async () => {
    show(view({ main: { kind: 'lock', label: 'Lock the numbers', confirm: 'Sure?' } }), 'squares')
    await press('Lock the numbers')
    await waitFor(() => expect(db.writes).toHaveLength(2))
    expect(db.writes[0]).toMatchObject({ table: 'sq_pools', patch: { numbers_locked: true } })
    expect(db.writes[1]).toEqual({ table: 'pools', patch: { status: 'locked' } })
  })

  it('archives and brings back; bringing back needs no question', async () => {
    show(view({ step: 'finished', main: { kind: 'archive', label: 'Archive', confirm: 'Sure?' } }))
    await press('Archive')
    await waitFor(() => expect(db.writes).toEqual([{ table: 'pools', patch: { archived_at: expect.any(String) } }]))
    db.writes.length = 0
    show(view({ step: 'finished', alt: { kind: 'unarchive', label: 'Bring it back', confirm: null } }))
    await userEvent.setup().click(screen.getByRole('button', { name: 'Bring it back' }))
    await waitFor(() => expect(db.writes).toEqual([{ table: 'pools', patch: { archived_at: null } }]))
  })

  it('a refusal keeps the dialog open with the reason, and the page is read again', async () => {
    fetchMock.mockResolvedValue(reply(409, { error: 'The season is not over yet. Week 18 has to be final first.' }))
    show(view({ main: { kind: 'finish', label: 'Finish the pool', confirm: 'Sure?' } }), 'nfl_desperation')
    await press('Finish the pool')
    expect(await within(screen.getByRole('alertdialog')).findByRole('alert')).toHaveTextContent('The season is not over yet.')
    expect(toast.success).not.toHaveBeenCalled()
    expect(refresh).toHaveBeenCalled()
  })

  it('no connection says so, and a write the database let through for nobody is a failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const { unmount } = show(view({ main: { kind: 'finish', label: 'Finish the pool', confirm: 'Sure?' } }))
    await press('Finish the pool')
    expect(await screen.findByRole('alert')).toHaveTextContent('That did not go through. Check your connection and try again.')
    unmount()
    db.answer = { data: [], error: null }
    show(view({ main: { kind: 'finish', label: 'Finish the pool', confirm: 'Sure?' } }), 'squares')
    await press('Finish the pool')
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was changed.')
  })

  it('a double tap sends one request', async () => {
    let finish = (_: unknown) => {}
    fetchMock.mockReturnValue(new Promise((r) => { finish = r }))
    show(view({ main: { kind: 'finish', label: 'Finish the pool', confirm: 'Sure?' } }))
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Finish the pool' }))
    await user.dblClick(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Finish the pool' }))
    expect(fetchMock).toHaveBeenCalledOnce()
    finish(reply(200, {}))
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
  })
})
