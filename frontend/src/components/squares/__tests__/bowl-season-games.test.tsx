import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BowlSeasonGames, type BowlSeasonGame } from '../bowl-season-games'
import { PlayoffContent } from '../playoff-content'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh }),
}))

vi.mock('@/lib/supabase/client', () => {
  const channel = { on: () => channel, subscribe: () => channel }
  const query: Record<string, unknown> = {}
  Object.assign(query, {
    select: () => query,
    eq: () => query,
    not: () => query,
    in: () => query,
    order: () => query,
    then: (resolve: (v: { data: never[]; error: null }) => void) => resolve({ data: [], error: null }),
  })
  return {
    createClient: () => ({ channel: () => channel, removeChannel: vi.fn(), from: () => query }),
  }
})

const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const squares = digits.flatMap((r) =>
  digits.map((c) => ({
    id: `sq-${r}-${c}`,
    row_index: r,
    col_index: c,
    participant_name: `Player ${r}${c}`,
    verified: true,
  }))
)

function game(overrides: Partial<BowlSeasonGame>): BowlSeasonGame {
  return {
    id: 'g',
    game_name: 'Some Bowl',
    home_team: 'Home U',
    away_team: 'Away St',
    home_score: null,
    away_score: null,
    halftime_home_score: null,
    halftime_away_score: null,
    round: 'cfb_bowl',
    status: 'scheduled',
    pays_halftime: false,
    display_order: 1,
    espn_game_id: 'espn-1',
    current_period: null,
    current_clock: null,
    game_time: '2099-12-19T22:30:00Z',
    included: true,
    ...overrides,
  }
}

// A finished game (long past), two upcoming ones, one of them left out
const finished = game({
  id: 'g-final',
  game_name: 'Finished Bowl',
  game_time: '2020-12-12T18:00:00Z',
  status: 'final',
  home_score: 27,
  away_score: 13,
})
const upcoming = game({ id: 'g-next', game_name: 'Upcoming Bowl', game_time: '2099-12-19T22:30:00Z' })
const leftOut = game({
  id: 'g-out',
  game_name: 'Skipped Bowl',
  game_time: '2099-12-20T01:00:00Z',
  included: false,
})
const semifinal = game({
  id: 'g-sf',
  game_name: 'Playoff Semifinal',
  round: 'cfp_sf',
  game_time: '2100-01-09T00:30:00Z',
  home_team: 'TBD',
  away_team: 'TBD',
})

const listProps = {
  sqPoolId: '11111111-1111-4111-8111-111111111111',
  canManage: true,
  numbersLocked: true,
  reverseScoring: false,
  squares,
  rowNumbers: digits,
  colNumbers: digits,
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  refresh.mockClear()
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: 'Added 47 games.' }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('BowlSeasonGames: the commissioner list', () => {
  it('shows every game under its Central kickoff day with the kickoff time', () => {
    render(<BowlSeasonGames {...listProps} games={[finished, upcoming, leftOut, semifinal]} />)

    // 22:30Z on Dec 19 is 4:30 PM Central the same day; 01:00Z on Dec 20 is 7:00 PM on Dec 19
    const dec19 = screen.getByRole('region', { name: /december 19$/i, hidden: false })
    expect(within(dec19).getByText('Upcoming Bowl')).toBeInTheDocument()
    expect(within(dec19).getByText('4:30 PM CT')).toBeInTheDocument()
    expect(within(dec19).getByText('Skipped Bowl')).toBeInTheDocument()
    expect(within(dec19).getByText('7:00 PM CT')).toBeInTheDocument()

    expect(screen.getByText('Playoff Semifinal')).toBeInTheDocument()
    expect(screen.getByText('Semifinal')).toBeInTheDocument()
    expect(screen.getByText('Finished Bowl')).toBeInTheDocument()
    expect(screen.getByText(/earlier games/i)).toBeInTheDocument()
  })

  it('keeps a left-out game on the list, marked, and counts it separately', () => {
    render(<BowlSeasonGames {...listProps} games={[finished, upcoming, leftOut]} />)
    expect(screen.getAllByText('Left out').length).toBeGreaterThan(0)
    expect(screen.getByText('2 games · 1 final · 1 left out')).toBeInTheDocument()
  })

  it('names the winner of a final game', () => {
    render(<BowlSeasonGames {...listProps} games={[finished]} />)
    // 27-13: home digit 7 picks the row, away digit 3 the column
    expect(screen.getByText('Player 73')).toBeInTheDocument()
  })

  it('locks both switches once a game has kicked off, and leaves them open before', () => {
    render(<BowlSeasonGames {...listProps} games={[finished, upcoming]} />)

    expect(screen.getByRole('switch', { name: /finished bowl: count this game/i })).toBeDisabled()
    const lockedChoice = screen.getByRole('group', { name: /finished bowl: what this game pays/i })
    for (const button of within(lockedChoice).getAllByRole('button')) expect(button).toBeDisabled()
    expect(screen.getByText('Locked at kickoff')).toBeInTheDocument()

    expect(screen.getByRole('switch', { name: /upcoming bowl: count this game/i })).toBeEnabled()
    const openChoice = screen.getByRole('group', { name: /upcoming bowl: what this game pays/i })
    for (const button of within(openChoice).getAllByRole('button')) expect(button).toBeEnabled()
  })

  it('starts every game on "Final only"', () => {
    render(<BowlSeasonGames {...listProps} games={[upcoming]} />)
    const choice = screen.getByRole('group', { name: /upcoming bowl: what this game pays/i })
    expect(within(choice).getByRole('button', { name: 'Final only' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(choice).getByRole('button', { name: 'Final + half' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('leaving a game out saves that one game', async () => {
    render(<BowlSeasonGames {...listProps} games={[upcoming]} />)
    await userEvent.click(screen.getByRole('switch', { name: /upcoming bowl: count this game/i }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/squares/bowl-games')
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(init.body)).toEqual({ gameId: 'g-next', included: false })
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it('turning halftime on saves that one game', async () => {
    render(<BowlSeasonGames {...listProps} games={[upcoming]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Final + half' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ gameId: 'g-next', paysHalftime: true })
  })

  it('shows the reason when a change is refused', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'This game has kicked off.' }), { status: 409 })
    )
    render(<BowlSeasonGames {...listProps} games={[upcoming]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Final + half' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This game has kicked off.')
  })

  it('offers the playoff first and already chosen, and loads just the playoff', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Added 11 games.' }), { status: 200 }))
    render(<BowlSeasonGames {...listProps} games={[]} />)
    expect(screen.getByText(/games will be added here/i)).toBeInTheDocument()

    const choices = within(screen.getByRole('radiogroup', { name: /which games to load/i })).getAllByRole('radio')
    expect(choices).toHaveLength(2)
    expect(choices[0]).toHaveAccessibleName(/playoff games only/i)
    expect(choices[1]).toHaveAccessibleName(/every bowl and the playoff/i)
    expect(choices[0]).toBeChecked()
    expect(choices[1]).not.toBeChecked()

    await userEvent.click(screen.getByRole('button', { name: 'Load games from ESPN' }))

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/squares/bowl-games')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ sqPoolId: listProps.sqPoolId, scope: 'playoff' })
    expect(await screen.findByRole('status')).toHaveTextContent('Added 11 games.')
  })

  it('loads every bowl too when the commissioner picks that', async () => {
    render(<BowlSeasonGames {...listProps} games={[]} />)
    await userEvent.click(screen.getByRole('radio', { name: /every bowl and the playoff/i }))
    await userEvent.click(screen.getByRole('button', { name: 'Load games from ESPN' }))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ sqPoolId: listProps.sqPoolId, scope: 'all' })
  })

  it('keeps a playoff-only pool on the playoff when its games are updated', async () => {
    render(<BowlSeasonGames {...listProps} games={[semifinal]} />)
    expect(screen.getByRole('radio', { name: /playoff games only/i })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Update games from ESPN' }))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ scope: 'playoff' })
  })

  it('keeps a pool that already has bowls on every bowl when its games are updated', async () => {
    render(<BowlSeasonGames {...listProps} games={[upcoming, semifinal]} />)
    expect(screen.getByRole('radio', { name: /every bowl and the playoff/i })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Update games from ESPN' }))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ scope: 'all' })
  })

  it('offers no score entry for a game whose teams are not set, and says why', () => {
    render(<BowlSeasonGames {...listProps} games={[upcoming, semifinal]} />)
    // one Score button: the bowl with both teams named
    expect(screen.getAllByRole('button', { name: 'Score' })).toHaveLength(1)
    expect(screen.getByText(/can be scored once both teams are set/i)).toBeInTheDocument()
  })

  it('still lets the commissioner name the teams of a TBD game after its scheduled kickoff', () => {
    const overdue = { ...semifinal, id: 'g-overdue', game_name: 'Overdue Semifinal', game_time: '2020-01-09T00:30:00Z' }
    render(<BowlSeasonGames {...listProps} games={[finished, overdue]} />)
    // the finished game with known teams has no pencil; the TBD one keeps it
    expect(screen.getAllByRole('button', { name: /edit teams/i })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Score' })).not.toBeInTheDocument()
  })

  it('gives someone who is not the commissioner the list and nothing to change', () => {
    render(<BowlSeasonGames {...listProps} canManage={false} games={[upcoming, leftOut]} />)
    expect(screen.getByText('Upcoming Bowl')).toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /espn/i })).not.toBeInTheDocument()
  })
})

const contentProps = {
  sqPoolId: listProps.sqPoolId,
  poolId: 'pool-1',
  publicSlug: 'bowls',
  reverseScoring: false,
  mode: 'full_playoff',
  poolStatus: 'locked',
  squares,
  winners: [],
  isCommissioner: true,
  numbersLocked: true,
  rowNumbers: digits,
  colNumbers: digits,
}

describe('PlayoffContent with games', () => {
  it('a left-out game does not hold up completing a bowl-season pool', () => {
    render(<PlayoffContent {...contentProps} eventType="custom" games={[finished, leftOut]} />)
    expect(screen.getByRole('button', { name: /complete pool/i })).toBeInTheDocument()
  })

  it('a bowl-season pool with a game still to play cannot be completed yet', () => {
    render(<PlayoffContent {...contentProps} eventType="custom" games={[finished, upcoming]} />)
    expect(screen.queryByRole('button', { name: /complete pool/i })).not.toBeInTheDocument()
    expect(screen.getByText('1 of 2 games final')).toBeInTheDocument()
  })

  it('an NFL pool still lists a game whose round it does not know, under "Other games"', () => {
    const wildCard = game({ id: 'wc', game_name: 'AFC Wild Card 1', round: 'wild_card', espn_game_id: null })
    const stray = game({ id: 'stray', game_name: 'Stray Game', round: 'cfb_bowl', espn_game_id: null })
    render(<PlayoffContent {...contentProps} eventType="nfl_playoffs" games={[wildCard, stray]} />)
    expect(screen.getByText('AFC Wild Card 1')).toBeInTheDocument()
    expect(screen.getByText('Other games')).toBeInTheDocument()
    expect(screen.getByText('Stray Game')).toBeInTheDocument()
  })
})
