import { expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PublicParticipantList } from '../public-participant-list'

it.each([[5, 'of 25 squares claimed'], [10, 'of 100 squares claimed']] as const)('a %i-wide grid says how many squares it has', async (gridSize, words) => {
  render(
    <PublicParticipantList gridSize={gridSize} selectedParticipantName={null} onSelectParticipant={() => {}}
      squares={[{ id: 's', row_index: 0, col_index: 0, participant_name: 'Pat', verified: false }]} />
  )
  await userEvent.click(screen.getByRole('button', { name: /everyone/i }))
  expect(screen.getByText(new RegExp(words))).toBeInTheDocument()
})
