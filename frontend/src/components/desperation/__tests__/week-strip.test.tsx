import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { WeekStrip } from '../week-strip'
import type { WeekCell } from '@/lib/desperation/history'

const cells: WeekCell[] = [
  { week_number: 1, final: true, result: { state: 'perfect', right: 7, counted: 7, points: 28, pointsLabel: 'pts' } },
  { week_number: 2, final: true, result: { state: 'busted', right: 3, counted: 5, points: 0, pointsLabel: 'pts' } },
  { week_number: 3, final: true, result: { state: 'no_picks', right: 0, counted: 0, points: 0, pointsLabel: 'pts' } },
  { week_number: 4, final: false, result: { state: 'alive', right: 2, counted: 4, points: 10, pointsLabel: 'max' } },
  { week_number: 5, final: false, result: null },
]

describe('WeekStrip', () => {
  it('renders one cell per week, each described for screen readers', () => {
    render(<WeekStrip cells={cells} />)
    expect(screen.getByLabelText('Week 1: perfect, 7/7, 28 pts')).toBeInTheDocument()
    expect(screen.getByLabelText('Week 2: busted, 3/5, 0 pts')).toBeInTheDocument()
    expect(screen.getByLabelText('Week 3: no picks')).toBeInTheDocument()
    expect(screen.getByLabelText('Week 4: alive, 2/4, 10 max')).toBeInTheDocument()
    expect(screen.getByLabelText('Week 5: hidden until the week locks')).toBeInTheDocument()
    expect(screen.getAllByRole('img')).toHaveLength(5)
  })

  it('shows the points in each visible cell and a dash for a hidden one', () => {
    render(<WeekStrip cells={cells} />)
    expect(screen.getByLabelText(/week 1/i)).toHaveTextContent('28')
    expect(screen.getByLabelText(/week 2/i)).toHaveTextContent('0')
    expect(screen.getByLabelText(/week 4/i)).toHaveTextContent('10')
    expect(screen.getByLabelText(/week 5/i)).toHaveTextContent('—')
  })

  it('renders nothing when there are no weeks yet', () => {
    const { container } = render(<WeekStrip cells={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
