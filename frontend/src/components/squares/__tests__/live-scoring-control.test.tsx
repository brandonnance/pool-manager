import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { LiveScoringControl } from '../live-scoring-control'

const mockRefresh = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}))

// The control never writes from the browser: no Supabase client may be created
const createClient = vi.fn()
vi.mock('@/lib/supabase/client', () => ({ createClient: () => createClient() }))

const mockFetch = vi.fn()

describe('LiveScoringControl', () => {
  const defaultProps = {
    gameId: 'game-1',
    espnGameId: '401772981',
    currentStatus: 'scheduled',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', mockFetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('a game not linked to ESPN', () => {
    it('says how it would update on its own, with no sync button', () => {
      render(<LiveScoringControl {...defaultProps} espnGameId={null} />)
      expect(screen.getByText('Link this game to its ESPN game to update scores on its own.')).toBeInTheDocument()
      expect(screen.queryByRole('button')).not.toBeInTheDocument()
    })
  })

  describe('a linked game', () => {
    it('shows Sync now and says it updates on its own, with no Start Live', () => {
      render(<LiveScoringControl {...defaultProps} />)
      expect(screen.getByRole('button', { name: /sync now/i })).toBeInTheDocument()
      expect(screen.getByText('Updates on its own during the game')).toBeInTheDocument()
      expect(screen.getByText('ESPN: 401772981')).toBeInTheDocument()
      expect(screen.queryByText(/start live/i)).not.toBeInTheDocument()
    })

    it('has a full-size tap target', () => {
      render(<LiveScoringControl {...defaultProps} currentStatus="in_progress" />)
      expect(screen.getByRole('button', { name: /sync now/i }).className).toMatch(/\bmin-h-11\b/)
    })

    it('shows only the ESPN badge once the game is final', () => {
      render(<LiveScoringControl {...defaultProps} currentStatus="final" />)
      expect(screen.getByText('ESPN: 401772981')).toBeInTheDocument()
      expect(screen.queryByRole('button')).not.toBeInTheDocument()
    })
  })

  describe('Sync now', () => {
    it('asks the server to sync the game once, then refreshes the page', async () => {
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, status: 'in_progress', final: false }) })
      render(<LiveScoringControl {...defaultProps} />)
      fireEvent.click(screen.getByRole('button', { name: /sync now/i }))

      await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1))
      expect(mockFetch).toHaveBeenCalledTimes(1)
      expect(mockFetch).toHaveBeenCalledWith('/api/squares/sync-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sqGameId: 'game-1' }),
      })
      expect(createClient).not.toHaveBeenCalled()
    })

    it('does not keep polling after a sync', async () => {
      vi.useFakeTimers()
      try {
        mockFetch.mockResolvedValue({ ok: true, json: async () => ({ success: true, status: 'in_progress', final: false }) })
        render(<LiveScoringControl {...defaultProps} />)
        fireEvent.click(screen.getByRole('button', { name: /sync now/i }))
        await act(() => vi.advanceTimersByTimeAsync(5 * 60_000))
        expect(mockFetch).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }
    })

    it("shows the server's error, and still refreshes in case the score saved", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'The score is saved, but the winners did not save (x). Tap Sync now to try again.' }),
      })
      render(<LiveScoringControl {...defaultProps} />)
      fireEvent.click(screen.getByRole('button', { name: /sync now/i }))

      expect(await screen.findByRole('alert')).toHaveTextContent('The score is saved, but the winners did not save')
      expect(mockRefresh).toHaveBeenCalledTimes(1)
    })

    it('shows a plain error when the request fails without a message', async () => {
      mockFetch.mockResolvedValueOnce({ ok: false, json: async () => ({}) })
      render(<LiveScoringControl {...defaultProps} />)
      fireEvent.click(screen.getByRole('button', { name: /sync now/i }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Sync failed. Try again.')
    })

    it('says so when the connection drops', async () => {
      mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      render(<LiveScoringControl {...defaultProps} />)
      fireEvent.click(screen.getByRole('button', { name: /sync now/i }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server. Try again.')
      expect(mockRefresh).not.toHaveBeenCalled()
    })
  })
})
