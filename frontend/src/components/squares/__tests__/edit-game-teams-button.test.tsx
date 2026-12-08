import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { EditGameTeamsButton } from '../edit-game-teams-button'

const mockRefresh = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}))

// The dialog never writes from the browser: no Supabase client may be created
const createClient = vi.fn()
vi.mock('@/lib/supabase/client', () => ({ createClient: () => createClient() }))

const mockFetch = vi.fn()

const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })

// Typed the other way round from ESPN, which has the Rams at home
const props = {
  gameId: 'game-1',
  gameName: 'Super Bowl',
  homeTeam: 'Kansas City Chiefs',
  awayTeam: 'Los Angeles Rams',
  espnGameId: null,
}

function open(extra: Partial<React.ComponentProps<typeof EditGameTeamsButton>> = {}) {
  render(<EditGameTeamsButton {...props} {...extra} />)
  fireEvent.click(screen.getByRole('button', { name: /edit teams/i }))
}

const save = () => screen.getByRole('button', { name: /^save$/i })
const espnField = () => screen.queryByLabelText(/espn game id/i)

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', mockFetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('EditGameTeamsButton on a single-game pool or a College Football game', () => {
  it('has no ESPN field', () => {
    open()
    expect(espnField()).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /check/i })).not.toBeInTheDocument()
  })

  it('saves the typed names through the server, without an ESPN id', async () => {
    mockFetch.mockResolvedValueOnce(reply(200, { success: true }))
    open()
    fireEvent.click(save())
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe('/api/squares/game-teams')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ sqGameId: 'game-1', homeTeam: 'Kansas City Chiefs', awayTeam: 'Los Angeles Rams' })
    expect(createClient).not.toHaveBeenCalled()
  })

  it('shows the server\'s message when the save is refused', async () => {
    mockFetch.mockResolvedValueOnce(reply(400, { error: 'Enter both teams.' }))
    open()
    fireEvent.click(save())
    expect(await screen.findByText('Enter both teams.')).toBeInTheDocument()
    expect(mockRefresh).not.toHaveBeenCalled()
  })
})

describe('EditGameTeamsButton on an NFL playoffs or March Madness game', () => {
  it('shows the teams ESPN lists before saving, and saves only after the check', async () => {
    mockFetch.mockResolvedValueOnce(
      reply(200, { espnGameId: '401873096', homeTeam: 'Los Angeles Rams', awayTeam: 'Kansas City Chiefs', bothNamed: true })
    )
    open({ linksToEspn: true })
    fireEvent.change(espnField()!, { target: { value: ' 401873096 ' } })
    expect(save()).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: /check/i }))
    expect(await screen.findByText('ESPN lists: Kansas City Chiefs at Los Angeles Rams')).toBeInTheDocument()
    expect(mockFetch.mock.calls[0][0]).toBe('/api/squares/game-teams?sqGameId=game-1&espnGameId=401873096')
    expect(save()).toBeEnabled()

    mockFetch.mockResolvedValueOnce(reply(200, { success: true }))
    fireEvent.click(save())
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
    expect(JSON.parse(mockFetch.mock.calls[1][1].body)).toEqual({
      sqGameId: 'game-1',
      homeTeam: 'Kansas City Chiefs',
      awayTeam: 'Los Angeles Rams',
      espnGameId: '401873096',
    })
    expect(createClient).not.toHaveBeenCalled()
  })

  it('needs a new check once the id is edited', async () => {
    mockFetch.mockResolvedValueOnce(
      reply(200, { espnGameId: '401873096', homeTeam: 'Los Angeles Rams', awayTeam: 'Kansas City Chiefs', bothNamed: true })
    )
    open({ linksToEspn: true })
    fireEvent.change(espnField()!, { target: { value: '401873096' } })
    fireEvent.click(screen.getByRole('button', { name: /check/i }))
    await screen.findByText(/ESPN lists:/)
    fireEvent.change(espnField()!, { target: { value: '401873097' } })
    expect(save()).toBeDisabled()
    expect(screen.queryByText(/ESPN lists:/)).not.toBeInTheDocument()
  })

  it('says so when ESPN does not know the id, and keeps Save off', async () => {
    mockFetch.mockResolvedValueOnce(reply(422, { error: 'ESPN has no game with that id.' }))
    open({ linksToEspn: true })
    fireEvent.change(espnField()!, { target: { value: '999' } })
    fireEvent.click(screen.getByRole('button', { name: /check/i }))
    expect(await screen.findByText('ESPN has no game with that id.')).toBeInTheDocument()
    expect(save()).toBeDisabled()
  })

  it('says the typed names are kept while ESPN has not named both teams', async () => {
    mockFetch.mockResolvedValueOnce(reply(200, { espnGameId: '401', homeTeam: 'Los Angeles Rams', awayTeam: 'TBD', bothNamed: false }))
    open({ linksToEspn: true })
    fireEvent.change(espnField()!, { target: { value: '401' } })
    fireEvent.click(screen.getByRole('button', { name: /check/i }))
    expect(await screen.findByText('ESPN lists: TBD at Los Angeles Rams')).toBeInTheDocument()
    expect(screen.getByText(/the names above are kept/i)).toBeInTheDocument()
  })

  it('saves without a check when the id is left empty', () => {
    open({ linksToEspn: true })
    expect(espnField()).toHaveValue('')
    expect(save()).toBeEnabled()
  })

  it('has full-size tap targets', () => {
    open({ linksToEspn: true })
    expect(screen.getByRole('button', { name: /edit teams/i, hidden: true }).className).toMatch(/\bsize-11\b/)
    expect(screen.getByRole('button', { name: /check/i }).className).toMatch(/\bmin-h-11\b/)
    expect(save().className).toMatch(/\bmin-h-11\b/)
  })
})
