import { describe, expect, it } from 'vitest'
import { askedNeeds, bowlNeeds, desperationNeeds, squaresNeeds, unverifiedPeople, type BowlNeedsFacts, type SquaresNeedsFacts } from '../needs-you'

const NOW = new Date('2026-12-17T18:00:00Z')
const lines = (needs: Array<{ text: string }>) => needs.map((n) => n.text)

const person = (name: string, verified = true) => ({ participant_name: name, verified })
const squares = (n: number, verified = true) => Array.from({ length: n }, (_, i) => person(`P${i}`, verified))

describe('unverifiedPeople', () => {
  it('counts a person once, however many squares they have and however their name is typed', () => {
    expect(unverifiedPeople([person('Ann', false), person('ann', false), person('Bob'), person('Cam', false), { participant_name: null, verified: false }])).toBe(2)
  })
  it('counts someone with one square left to verify', () => {
    expect(unverifiedPeople([person('Ann'), person('Ann', false)])).toBe(1)
  })
})

describe('squaresNeeds', () => {
  const facts = (over: Partial<SquaresNeedsFacts> = {}): SquaresNeedsFacts => ({
    step: 'accepting', hasLink: true, numbersLocked: false, gridSize: 10, squares: squares(100), games: [], ...over,
  })

  it('an empty grid asks for names', () => {
    expect(squaresNeeds(facts({ step: 'setup', squares: [] }), NOW)).toEqual([{ text: 'The grid is empty.', action: 'Add names', tab: 'entries' }])
  })
  it('counts open squares until the numbers are locked', () => {
    expect(squaresNeeds(facts({ squares: squares(71) }), NOW)).toEqual([{ text: '29 squares are still open.', action: 'See the grid', tab: 'entries' }])
    expect(lines(squaresNeeds(facts({ squares: squares(99) }), NOW))).toEqual(['1 square is still open.'])
    expect(squaresNeeds(facts({ step: 'playing', numbersLocked: true, squares: squares(99) }), NOW)).toEqual([])
  })
  it('counts to 25 on a 5×5 grid', () => {
    expect(lines(squaresNeeds(facts({ gridSize: 5, squares: squares(24) }), NOW))).toEqual(['1 square is still open.'])
    expect(squaresNeeds(facts({ gridSize: 5, squares: squares(25) }), NOW)).toEqual([])
  })
  it('asks for the people not verified, with the list narrowed to them', () => {
    expect(squaresNeeds(facts({ squares: [...squares(99), person('Zed', false)] }), NOW))
      .toEqual([{ text: '1 person is not verified.', action: 'See who', tab: 'entries', only: 'unverified' }])
  })
  it('points out a game that should be over', () => {
    const game = (hoursAgo: number, over = {}) => ({ status: 'in_progress', game_time: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(), ...over })
    const needs = (games: SquaresNeedsFacts['games']) => lines(squaresNeeds(facts({ step: 'playing', numbersLocked: true, games }), NOW))
    expect(needs([game(7)])).toEqual(['1 game should be over but has no final score.'])
    expect(needs([game(7), game(8)])).toEqual(['2 games should be over but have no final score.'])
    expect(needs([game(3), game(7, { status: 'final' }), game(7, { included: false }), { status: 'scheduled', game_time: null }])).toEqual([])
  })
  it('asks for a share link when there is none', () => {
    expect(squaresNeeds(facts({ hasLink: false }), NOW)).toEqual([{ text: 'The pool has no share link yet.', action: 'Set it up', tab: 'settings' }])
  })
  it('a finished pool needs nothing', () => {
    expect(squaresNeeds(facts({ step: 'finished', hasLink: false, numbersLocked: true, squares: squares(80, false) }), NOW)).toEqual([])
  })
})

describe('bowlNeeds', () => {
  const sent = { confirmation_sent_at: '2026-12-08T00:00:00Z', confirmation_error: null, owes: 0, entries: [{ verified: true }] }
  const game = (over = {}) => ({ round: 'bowl', included: true, voided: false, pending_change: null, ...over })
  const facts = (over: Partial<BowlNeedsFacts> = {}): BowlNeedsFacts => ({
    step: 'accepting', blockers: [], games: [game()], syncError: null, entrants: [sent], picksLocked: false, ...over,
  })

  it('has nothing to say about a pool in good order', () => {
    expect(bowlNeeds(facts())).toEqual([])
  })
  it('lists each thing that blocks opening, all on the Games tab', () => {
    expect(bowlNeeds(facts({ step: 'setup', blockers: ['Confirm the 12 playoff seeds.', 'Another one.'], entrants: [] })))
      .toEqual([{ text: 'Confirm the 12 playoff seeds.', action: 'See games', tab: 'games' }, { text: 'Another one.', action: 'See games', tab: 'games' }])
  })
  it('counts the games ESPN changed, not a dropped or a voided one', () => {
    const changed = { pending_change: { kind: 'canceled' } }
    expect(bowlNeeds(facts({ games: [game(changed), game({ ...changed, included: false }), game({ ...changed, voided: true }), game({ ...changed, round: 'qf', included: false })] })))
      .toEqual([{ text: 'ESPN changed 2 games.', action: 'Review', tab: 'games', urgent: true }])
  })
  it('says when the last check with ESPN failed', () => {
    expect(bowlNeeds(facts({ syncError: 'ESPN answered 500' }))).toEqual([{ text: 'The last check with ESPN failed.', action: 'See games', tab: 'games', urgent: true }])
  })
  it('counts emails that did not go out and people who owe, each with its filter', () => {
    const unsent = { ...sent, confirmation_sent_at: null, confirmation_error: 'bounced' }
    const owing = { ...sent, owes: 2 }
    expect(bowlNeeds(facts({ entrants: [sent, unsent, unsent, owing] }))).toEqual([
      { text: '2 confirmation emails did not go out.', action: 'See who', tab: 'entries', only: 'unsent', urgent: true },
      { text: '1 person owes a pick.', action: 'See who', tab: 'entries', only: 'owes' },
    ])
  })
  it('stops asking for picks once they are locked', () => {
    expect(bowlNeeds(facts({ step: 'playing', picksLocked: true, entrants: [{ ...sent, owes: 1 }] }))).toEqual([])
  })
  it('counts entries, not people, that are not verified', () => {
    expect(bowlNeeds(facts({ entrants: [{ ...sent, entries: [{ verified: false }, { verified: false }, { verified: true }] }] })))
      .toEqual([{ text: '2 entries are not verified.', action: 'See who', tab: 'entries', only: 'unverified' }])
  })
  it('a finished pool needs nothing', () => {
    expect(bowlNeeds(facts({ step: 'finished', syncError: 'x', entrants: [{ ...sent, entries: [{ verified: false }] }] }))).toEqual([])
  })
})

describe('desperationNeeds', () => {
  const week = (n: number, over = {}) => ({ week_number: n, last_kickoff_at: '2026-12-15T01:15:00Z', status: 'final', ...over })
  const weeks = (n: number) => Array.from({ length: n }, (_, i) => week(i + 1))
  const player = (over = {}) => ({ active: true, invite_sent_at: '2026-09-01T00:00:00Z', last_seen_at: '2026-09-02T00:00:00Z', ...over })

  it('asks for the schedule first', () => {
    expect(desperationNeeds({ step: 'setup', weeks: [], players: [] }, NOW)).toEqual([{ text: 'Load the season schedule.', action: 'See games', tab: 'games' }])
  })
  it('tells a player never emailed from one who never opened the link, and skips a turned-off one', () => {
    expect(desperationNeeds({
      step: 'playing', weeks: weeks(18),
      players: [player(), player({ last_seen_at: null }), player({ last_seen_at: null }), player({ invite_sent_at: null, last_seen_at: null }), player({ active: false, last_seen_at: null })],
    }, NOW)).toEqual([
      { text: '1 player was never emailed their link.', action: 'See who', tab: 'entries', only: 'not_sent' },
      { text: '2 players never opened their link.', action: 'See who', tab: 'entries', only: 'never_opened' },
    ])
  })
  it('says which week is over with a score missing, a day after its last kickoff', () => {
    const late = (over: object) => desperationNeeds({ step: 'playing', weeks: [week(13), week(14, over)], players: [] }, NOW)
    expect(late({ status: 'in_progress' })).toEqual([{ text: 'Week 14 is over but has no final scores yet.', action: 'See games', tab: 'games', urgent: true }])
    expect(late({ status: 'in_progress', last_kickoff_at: '2026-12-17T01:15:00Z' })).toEqual([])
    expect(late({ status: 'open', last_kickoff_at: null })).toEqual([])
  })
  it('a finished pool needs nothing', () => {
    expect(desperationNeeds({ step: 'finished', weeks: weeks(18), players: [player({ last_seen_at: null })] }, NOW)).toEqual([])
  })
})

describe('askedNeeds', () => {
  it('says how many asked to help run the pool, until it is finished', () => {
    expect(askedNeeds('playing', 0)).toEqual([])
    expect(askedNeeds('playing', 1)).toEqual([{ text: '1 person asked to help run this pool.', action: 'See who', tab: 'settings' }])
    expect(askedNeeds('setup', 2)[0].text).toBe('2 people asked to help run this pool.')
    expect(askedNeeds('finished', 2)).toEqual([])
  })
})
