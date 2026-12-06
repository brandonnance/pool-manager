import { describe, it, expect, vi } from 'vitest'
import { act } from 'react'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { buildSheet } from '@/lib/bowl/entry-rules'
import type { SlotPicks } from '@/lib/bowl/bracket'
import { labelPicks } from '@/lib/bowl/submit-view'
import type { EntrantView } from '@/lib/bowl/server'
import { pool25, rows2025 } from '@/lib/bowl/__tests__/helpers'
import { MyEntries } from '../my-entries'

const sheet = buildSheet(pool25, 'Bowl Buster', rows2025, 0)
const s = sheet.seeds
const bracket: SlotPicks = {
  R1A: s[8].id, R1B: s[7].id, R1C: s[6].id, R1D: s[5].id,
  QFA: s[1].id, QFB: s[2].id, QFC: s[3].id, QFD: s[4].id,
  SFA: s[1].id, SFB: s[2].id, F: s[1].id,
}
const listed = labelPicks(sheet, { bowlPicks: Object.fromEntries(sheet.bowls.map(g => [g.id, g.away!.id])), bracket })
const TOTAL = sheet.bowls.length + 11

const entry = (id: string, entryName: string): EntrantView['entries'][number] => ({
  id, entryName, tiebreaker: 52, submittedAt: '2026-12-06T10:00:00.000Z', ...listed,
  saved: { bowlPicks: {}, bracket: {} }, needsPick: [],
})
const entries = [entry('ey-1', 'Pat One'), entry('ey-2', 'Pat Two')]

describe('MyEntries', () => {
  it('shows each entry with its name, champion and tiebreaker', () => {
    render(<MyEntries entries={entries} />)
    const one = screen.getByRole('article', { name: 'Pat One' })
    expect(within(one).getByText(/Champion pick:/)).toHaveTextContent('Champion pick: Indiana. Tiebreaker: 52 total points.')
    expect(screen.getByRole('article', { name: 'Pat Two' })).toBeInTheDocument()
  })

  it('lists the picks the way the done screen does', () => {
    render(<MyEntries entries={[entries[0]]} />)
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(TOTAL)
    expect(items[0]).toHaveTextContent(`${listed.picks[0].game}${listed.picks[0].team}`)
    expect(items[0].parentElement).toHaveClass('[columns:16rem_3]', 'gap-x-6')
    for (const li of items) expect(li).toHaveClass('break-inside-avoid')
  })

  it('folds the pick list behind a button on phones and always shows it from md up', () => {
    render(<MyEntries entries={[entries[0]]} />)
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
    const html = renderToString(<MyEntries entries={entries} />)
    const container = document.createElement('div')
    container.innerHTML = html
    document.body.appendChild(container)
    const onRecoverableError = vi.fn()
    let root: ReturnType<typeof hydrateRoot> | undefined
    await act(async () => {
      root = hydrateRoot(container, <MyEntries entries={entries} />, { onRecoverableError })
    })
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(container.querySelectorAll('[aria-expanded="false"]')).toHaveLength(2)
    act(() => root!.unmount())
    container.remove()
  })

  it('says so plainly when there are no entries', () => {
    render(<MyEntries entries={[]} />)
    expect(screen.getByText("You don't have any entries in this pool.")).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('shows no pick list or champion when an entry has no picks to list', () => {
    render(<MyEntries entries={[{ ...entries[0], picks: [], champion: '' }]} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(screen.getByText(/Tiebreaker:/)).toHaveTextContent('Tiebreaker: 52 total points.')
    expect(screen.queryByText(/Champion pick/)).not.toBeInTheDocument()
  })
})
