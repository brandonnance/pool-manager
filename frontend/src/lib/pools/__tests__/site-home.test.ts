import { describe, it, expect } from 'vitest'
import { bowlMoments, comingUp, desperationMoments, homeNeeds, joinNeeds, numbersNeed, squaresMoments } from '../site-home'

const NOW = new Date('2026-12-17T18:00:00Z')
const POOL = { id: 'p1', name: 'CFP Squares' }
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000).toISOString()

describe('homeNeeds', () => {
  it('names the pool on each line, links to the tab with its filter, and puts urgent lines first', () => {
    const list = homeNeeds([
      { pool: POOL, needs: [{ text: '3 people are not verified.', action: 'See who', tab: 'entries', only: 'unverified' }] },
      { pool: { id: 'p2', name: 'Bowl' }, needs: [
        { text: 'ESPN changed 1 game.', action: 'Review', tab: 'games', urgent: true },
        { text: 'No link.', action: 'Set it up', tab: 'overview' },
      ] },
    ])
    expect(list.map((n) => [n.poolName, n.text, n.href, n.urgent])).toEqual([
      ['Bowl', 'ESPN changed 1 game.', '/pools/p2?tab=games', true],
      ['CFP Squares', '3 people are not verified.', '/pools/p1?tab=entries&show=unverified', false],
      ['Bowl', 'No link.', '/pools/p2', false],
    ])
  })
})

describe('numbersNeed', () => {
  const games = [{ status: 'scheduled', game_time: at(26), included: true }, { status: 'scheduled', game_time: at(50), included: true }]
  it('warns when the first game is under two days away and the numbers are not locked', () => {
    expect(numbersNeed({ step: 'accepting', numbersLocked: false, games }, NOW))
      .toMatchObject([{ text: 'The numbers are not locked. First game:', at: at(26), urgent: true, tab: 'overview' }])
  })
  it('says so when the first game has started', () => {
    expect(numbersNeed({ step: 'accepting', numbersLocked: false, games: [{ status: 'in_progress', game_time: at(-1) }] }, NOW))
      .toMatchObject([{ text: 'The first game has started and the numbers are not locked.', urgent: true }])
  })
  it('stays quiet once locked, finished, further away, or when the only early game is left out', () => {
    expect(numbersNeed({ step: 'playing', numbersLocked: true, games }, NOW)).toEqual([])
    expect(numbersNeed({ step: 'finished', numbersLocked: false, games }, NOW)).toEqual([])
    expect(numbersNeed({ step: 'accepting', numbersLocked: false, games: [{ status: 'scheduled', game_time: at(49) }] }, NOW)).toEqual([])
    expect(numbersNeed({ step: 'accepting', numbersLocked: false, games: [{ status: 'scheduled', game_time: at(3), included: false }] }, NOW)).toEqual([])
    expect(numbersNeed({ step: 'accepting', numbersLocked: false, games: [] }, NOW)).toEqual([])
  })
})

describe('joinNeeds', () => {
  it('sends to the members page, and says nothing for a finished pool or an empty queue', () => {
    expect(joinNeeds('accepting', 2)).toMatchObject([{ text: '2 people asked to join.', page: 'members' }])
    expect(joinNeeds('accepting', 1)).toMatchObject([{ text: '1 person asked to join.' }])
    expect(joinNeeds('accepting', 0)).toEqual([])
    expect(joinNeeds('finished', 2)).toEqual([])
    expect(homeNeeds([{ pool: POOL, needs: joinNeeds('accepting', 2) }])[0].href).toBe('/pools/p1/members')
  })
})

describe('what is coming up', () => {
  it('Squares: the next game, called the first game until one has kicked off', () => {
    const next = { status: 'scheduled', game_time: at(5), away_team: 'Indiana', home_team: 'BYU', game_name: 'Playoff First Round' }
    const later = { ...next, game_time: at(9), away_team: 'Iowa' }
    expect(squaresMoments([later, next], NOW)).toEqual([{ at: at(5), text: 'First game: Indiana at BYU' }])
    expect(squaresMoments([{ ...next, status: 'final', game_time: at(-5) }, later], NOW)).toEqual([{ at: at(9), text: 'Iowa at BYU' }])
    expect(squaresMoments([{ ...next, included: false }], NOW)).toEqual([])
  })
  it('Squares: a game with no teams yet goes by its name', () => {
    expect(squaresMoments([{ status: 'scheduled', game_time: at(5), away_team: 'TBD', home_team: 'BYU', game_name: 'Quarterfinal' }], NOW))
      .toEqual([{ at: at(5), text: 'First game: Quarterfinal' }])
  })

  const bowl = (over = {}) => ({ name: 'Boca Raton Bowl', round: 'bowl', bracket_slot: null, kickoff_at: at(8), status: 'scheduled', included: true, voided: false, kickoff_tbd: false, away_team: null, home_team: null, ...over })
  it('Bowl Buster: the pick lock while it is ahead, and the next game', () => {
    expect(bowlMoments({ lock_at: at(2) }, [bowl({ kickoff_at: at(20) }), bowl()], NOW))
      .toEqual([{ at: at(2), text: 'Picks lock' }, { at: at(8), text: 'Boca Raton Bowl' }])
    expect(bowlMoments({ lock_at: at(-2) }, [bowl({ voided: true }), bowl({ included: false }), bowl({ kickoff_at: null }), bowl({ kickoff_tbd: true })], NOW)).toEqual([])
  })
  it('Bowl Buster: a playoff game is named by its teams', () => {
    const r1 = bowl({ name: 'First Round', round: 'r1', away_team: { name: 'Iowa' }, home_team: { name: 'Tennessee' } })
    expect(bowlMoments({ lock_at: at(-2) }, [r1], NOW)).toEqual([{ at: at(8), text: 'First Round: Iowa at Tennessee' }])
  })

  it('Desperation: the next first kickoff and the next pick lock', () => {
    const week = (n: number, first: number, lock: number) => ({ week_number: n, first_kickoff_at: at(first), lock_at: at(lock) })
    expect(desperationMoments([week(14, -160, -100), week(15, 7, 72), week(16, 170, 240)], NOW))
      .toEqual([{ at: at(7), text: 'Week 15 starts' }, { at: at(72), text: 'Week 15 picks lock' }])
    expect(desperationMoments([week(15, -7, 60), week(16, 170, 240)], NOW))
      .toEqual([{ at: at(170), text: 'Week 16 starts' }, { at: at(60), text: 'Week 15 picks lock' }])
  })

  it('puts every pool together, soonest first, six at most', () => {
    const list = comingUp([
      { pool: POOL, moments: [5, 1, 9, 12].map((h) => ({ at: at(h), text: `${h}` })) },
      { pool: { id: 'p2', name: 'Bowl' }, moments: [3, 2, 20].map((h) => ({ at: at(h), text: `${h}` })) },
    ])
    expect(list.map((m) => m.text)).toEqual(['1', '2', '3', '5', '9', '12'])
    expect(list[1]).toMatchObject({ poolId: 'p2', poolName: 'Bowl' })
  })
})
