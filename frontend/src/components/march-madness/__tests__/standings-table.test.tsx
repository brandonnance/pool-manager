import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StandingsTable } from '../standings-table'
import type { MmEntry } from '../game-card'

const entry = (name: string, over: Partial<MmEntry> = {}): MmEntry => ({
  id: name, mm_pool_id: 'p', user_id: null, current_team_id: null, original_team_id: null,
  eliminated: false, eliminated_round: null, display_name: name, assigned_region: null, assigned_seed: null, ...over,
})

const names = () => screen.getAllByRole('row').slice(1).map((r) => r.querySelectorAll('td')[1].textContent)

describe('March Madness StandingsTable', () => {
  it('has no amount column', () => {
    render(<StandingsTable entries={[entry('Ann')]} poolTeams={[]} currentUserId={null} />)
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['#', 'Player', 'Current Team', 'Original Team', 'Status'])
    expect(screen.getAllByRole('cell')).toHaveLength(5)
  })

  it('lists players still alive by name, then the rest by how far they got', () => {
    render(
      <StandingsTable
        entries={[
          entry('Out early', { eliminated: true, eliminated_round: 'R64' }),
          entry('cara'),
          entry('Runner-up', { eliminated: true, eliminated_round: 'FINAL' }),
          entry('Ann'),
          entry('Bob'),
        ]}
        poolTeams={[]}
        currentUserId={null}
      />
    )
    expect(names()).toEqual(['Ann', 'Bob', 'cara', 'Runner-up', 'Out early'])
  })
})
