import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { NdJoinSettings } from '../nd-join-settings'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

describe('NdJoinSettings', () => {
  const joinSwitch = () => screen.getByRole('switch', { name: 'Anyone with the link can join' })

  it('follows the saved setting when the status strip changes it', () => {
    const { rerender } = render(<NdJoinSettings ndPoolId="nd" selfJoinEnabled allowMidseasonJoin />)
    expect(joinSwitch()).toBeChecked()
    rerender(<NdJoinSettings ndPoolId="nd" selfJoinEnabled={false} allowMidseasonJoin />)
    expect(joinSwitch()).not.toBeChecked()
    expect(screen.getByRole('switch', { name: 'Keep joining open after Week 1' })).toBeDisabled()
  })
})
