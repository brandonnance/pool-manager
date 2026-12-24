import { describe, it, expect } from 'vitest'
import { ndWeek } from '@/lib/desperation/__tests__/memory-admin'
import type { NdWeek } from '@/lib/desperation/types'
import { pool as bowlPoolRow, rows2025, seeds25 } from '@/lib/bowl/__tests__/helpers'
import { bowlView, desperationView, drawView, golfView, squaresView, type StatusText, type StatusView } from '../status-view'

/** The line as read, an instant as its ISO text in brackets. */
const say = (t: StatusText) => t.map((p) => (typeof p === 'string' ? p : `[${p.at}]`)).join('')
const brief = (v: StatusView) => ({ step: v.step, now: say(v.now), next: say(v.next), main: v.main && `${v.main.label}${v.main.disabled ? ' (off)' : ''}`, alt: v.alt?.label ?? null })

describe('squares', () => {
  const NOW = new Date('2026-12-17T12:00:00Z')
  const game = (status: string, game_time: string | null = '2026-12-19T00:00:00Z', included = true) => ({ status, game_time, included })
  const view = (over: Partial<Parameters<typeof squaresView>[0]> = {}) =>
    squaresView({ status: 'draft', archived: false, gridSize: 10, numbersLocked: false, named: 70, games: [game('scheduled', '2026-12-19T17:00:00Z'), game('scheduled')], ...over }, NOW)

  it('with an empty grid there is nothing to press: the first name opens it', () => {
    expect(brief(view({ named: 0 }))).toEqual({ step: 'setup', now: 'No names are on the grid yet.', next: 'It opens by itself when the first name goes on the grid.', main: null, alt: null })
  })

  it('counts the squares, names the first kickoff, and warns how many squares are still open', () => {
    const v = view()
    expect(brief(v)).toEqual({
      step: 'accepting', now: '70 of 100 squares are taken. The numbers are hidden.',
      next: 'You draw the numbers, and that locks the grid. First game: [2026-12-19T00:00:00Z].', main: 'Lock the numbers', alt: null,
    })
    expect(v.main?.confirm).toBe('This draws the numbers for everyone to see. They can never be drawn again. 30 squares are still open.')
    expect(view({ named: 99 }).main?.confirm).toContain('1 square is still open.')
    expect(view({ named: 100 }).main?.confirm).not.toContain('open')
  })

  it('says when the first game has already started, and leaves a game that does not count out of it', () => {
    expect(say(view({ games: [game('in_progress', '2026-12-17T01:00:00Z')] }).next)).toContain('The first game has already started.')
    expect(say(view({ games: [game('scheduled', '2026-12-17T01:00:00Z', false), game('scheduled')] }).next)).toContain('First game: [2026-12-19T00:00:00Z].')
    expect(say(view({ games: [] }).next)).toBe('You draw the numbers, and that locks the grid.')
  })

  it('counts to 25 on a 5×5 grid', () => {
    const v = view({ gridSize: 5, named: 24 })
    expect(say(v.now)).toBe('24 of 25 squares are taken. The numbers are hidden.')
    expect(v.main?.confirm).toBe('This draws the numbers for everyone to see. They can never be drawn again. 1 square is still open.')
    expect(view({ gridSize: 5, named: 25 }).main?.confirm).not.toMatch(/open/)
  })

  it('can be finished only when every game that counts is final', () => {
    const locked = { numbersLocked: true, status: 'locked' }
    expect(brief(view({ ...locked, games: [game('final'), game('in_progress'), game('final')] }))).toEqual({
      step: 'playing', now: '2 of 3 games are final.', next: 'You can finish it once all 3 games are final.', main: 'Finish the pool (off)', alt: null,
    })
    expect(brief(view({ ...locked, games: [game('final'), game('scheduled', null, false), game('final')] }))).toEqual({
      step: 'playing', now: 'All 2 games are final.', next: 'Finish it when the last score looks right.', main: 'Finish the pool', alt: null,
    })
    expect(brief(view({ ...locked, games: [] }))).toMatchObject({ now: 'The numbers are locked. No games are added yet.', main: 'Finish the pool (off)' })
    expect(brief(view({ ...locked, games: [game('in_progress')] }))).toMatchObject({ now: 'The game is not over yet.', next: 'You can finish it once the game is final.' })
    expect(brief(view({ ...locked, games: [game('final')] }))).toMatchObject({ now: 'The game is final.', main: 'Finish the pool' })
  })

  it('a finished pool can be archived, and an archived one brought back', () => {
    const done = { numbersLocked: true, status: 'completed', games: [game('final')] }
    expect(brief(view(done))).toEqual({ step: 'finished', now: 'The pool is finished.', next: 'Archive it when you no longer want it on your dashboard.', main: 'Archive', alt: null })
    expect(brief(view({ ...done, archived: true }))).toEqual({ step: 'finished', now: 'The pool is finished.', next: 'It is archived, so it no longer shows on your dashboard.', main: null, alt: 'Bring it back' })
  })
})

describe('bowl buster', () => {
  const lock = '2026-12-12T17:00:00Z'
  const NOW = new Date('2026-12-01T00:00:00Z')
  const ready = bowlPoolRow({ playoff_seeds: seeds25 as never, seeds_confirmed: true, lock_at: lock })
  const finish = { over: false, headline: null, detail: null, open: [] }
  const view = (over: Partial<Parameters<typeof bowlView>[0]> = {}, now = NOW) =>
    bowlView({ status: 'open', archived: false, bowlPool: ready, games: rows2025, entryCount: 0, finish, ...over }, now)

  it('lists what has to happen before it can open', () => {
    const v = view({ bowlPool: { ...ready, seeds_confirmed: false } })
    expect(brief(v)).toEqual({ step: 'setup', now: 'Nobody can enter yet.', next: 'You open it when the schedule and seeds are ready.', main: 'Open entries (off)', alt: null })
    expect(v.blockers).toEqual(['Confirm the 12 playoff seeds.'])
    expect(brief(view()).main).toBe('Open entries')
    expect(view().blockers).toEqual([])
  })

  it('closed again with entries in says so, and never that it accepts entries', () => {
    expect(brief(view({ entryCount: 24 }))).toMatchObject({ step: 'setup', now: 'Entries are closed for now. 24 entries are in.', main: 'Open entries' })
  })

  it('open: how many are in, when it locks by itself, and a way to close it', () => {
    const open = view({ bowlPool: { ...ready, entries_open: true, allow_edits: false }, entryCount: 1 })
    expect(brief(open)).toEqual({ step: 'accepting', now: '1 entry is in.', next: `It locks by itself when the first game kicks off: [${lock}].`, main: null, alt: 'Close entries' })
    expect(open.alt?.confirm).toBe('Nobody new can enter. Everyone already in keeps their entry.')
    expect(view({ bowlPool: { ...ready, entries_open: true, allow_edits: true } }).alt?.confirm).toBe('Nobody new can enter. Everyone already in can still change their picks until the lock.')
  })

  it('open with no kickoff time lets nobody in, and can still be closed', () => {
    expect(brief(view({ bowlPool: { ...ready, entries_open: true, lock_at: null } }))).toMatchObject({ step: 'setup', now: 'Entries are open, but no game has a kickoff time yet, so nobody can enter.', main: null, alt: 'Close entries' })
  })

  it('locked: counts the games that count, then shows the winner and lets the commissioner finish', () => {
    const later = new Date('2026-12-20T00:00:00Z')
    const games = rows2025.slice(0, 4).map((g, i) => ({ ...g, included: i < 3, voided: i === 0, status: 'scheduled' as const }))
    expect(brief(view({ games }, later))).toEqual({ step: 'playing', now: '1 of 3 games is final.', next: 'You can finish it once every game is final.', main: 'Finish the pool (off)', alt: null })
    expect(say(view({ games, finish: { ...finish, open: ['Rose Bowl'] } }, later).next)).toBe('Not over yet. Still open: Rose Bowl.')
    const over = { over: true, headline: 'Winner: Nina · 112 points', detail: null, open: [] }
    expect(brief(view({ entryCount: 5, finish: over }, later))).toMatchObject({ now: 'Every game is final. Winner: Nina · 112 points.', next: 'Finish it when the last score looks right.', main: 'Finish the pool' })
    expect(say(view({ entryCount: 5, finish: { ...over, detail: 'On the tiebreaker: guessed 50, the game had 51.' } }, later).now)).toContain('On the tiebreaker: guessed 50')
    expect(say(view({ entryCount: 5, finish: { ...over, headline: null } }, later).next)).toBe('The winner could not be read just now. Reload this page before you finish the pool.')
    expect(say(view({ entryCount: 0, finish: { ...over, headline: null } }, later).now)).toBe('Every game is final. No entries were in when picks locked.')
    expect(brief(view({ status: 'completed', entryCount: 5, finish: over }, later))).toMatchObject({ step: 'finished', now: 'Winner: Nina · 112 points.', main: 'Archive' })
  })
})

describe('nfl desperation', () => {
  const week = (n: number, start: string, lock: string, status = 'open') =>
    ndWeek(n, { first_kickoff_at: start, lock_at: lock, last_kickoff_at: new Date(Date.parse(lock) + 31 * 3600_000).toISOString(), status }) as unknown as NdWeek
  const W1 = week(1, '2026-09-10T00:20:00Z', '2026-09-13T17:00:00Z')
  const W2 = week(2, '2026-09-18T00:15:00Z', '2026-09-20T17:00:00Z')
  const base = { status: 'open', archived: false, weeks: [W1, W2], players: 20, selfJoin: true, lateJoin: false, seasonWeek: 1, playoffWeek: 2 }
  const view = (over: Partial<typeof base> = {}, at = '2026-09-01T00:00:00Z') => desperationView({ ...base, ...over }, new Date(at))

  it('opens only with a schedule', () => {
    const v = view({ status: 'draft', weeks: [] })
    expect(brief(v)).toEqual({ step: 'setup', now: 'Nobody can join yet.', next: 'You open it once the season schedule is loaded.', main: 'Open entries (off)', alt: null })
    expect(v.blockers).toEqual(['Load the season schedule.'])
    expect(brief(view({ status: 'draft' })).main).toBe('Open entries')
    expect(brief(view({ weeks: [] }))).toMatchObject({ step: 'setup', next: 'It opens by itself once the season schedule is loaded.', main: null })
  })

  it('open: says when joining closes by itself, or that late players may still come', () => {
    expect(brief(view())).toEqual({ step: 'accepting', now: '20 players are in.', next: 'Joining closes by itself when Week 1 locks: [2026-09-13T17:00:00Z].', main: null, alt: 'Close entries' })
    expect(say(view({ lateJoin: true }).next)).toBe('Week 1 locks [2026-09-13T17:00:00Z]. Late players can still join after that.')
  })

  it('closed before the season: only people the commissioner adds get in', () => {
    expect(brief(view({ selfJoin: false, players: 1 }))).toMatchObject({ step: 'accepting', now: '1 player is in. The share link takes nobody new, but you can still add people.', alt: 'Open entries again' })
  })

  it('in progress: the week, its lock, and who can still join', () => {
    const mid = '2026-09-15T12:00:00Z'
    expect(brief(view({}, mid))).toEqual({ step: 'playing', now: 'Week 2 of 2. Picks lock [2026-09-20T17:00:00Z].', next: 'You can finish it once Week 2 is final.', main: 'Finish the pool (off)', alt: null })
    expect(say(view({ lateJoin: true }, mid).next)).toBe('You can finish it once Week 2 is final. Late players can still join.')
    expect(say(view({}, '2026-09-20T20:00:00Z').now)).toBe("Week 2 of 2. This week's picks are locked.")
  })

  it('can be finished once both the season and the playoff week are final', () => {
    const over = { weeks: [{ ...W1, status: 'final' as const }, { ...W2, status: 'final' as const }] }
    const at = '2026-09-25T00:00:00Z'
    const v = view(over, at)
    expect(brief(v)).toEqual({ step: 'playing', now: 'Week 2 is final, so the season is over.', next: 'Finish it when the last score looks right.', main: 'Finish the pool', alt: null })
    expect(v.main?.confirm).toContain('private link')
    expect(brief(view({ ...over, status: 'completed' }, at))).toMatchObject({ step: 'finished', main: 'Archive' })
  })
})

describe('blind draw', () => {
  const base = { status: 'draft', archived: false, entries: 58, teams: 0, drawCompleted: false, teamsLinked: false, games: [] as Array<{ status: string }> }
  const view = (over: Partial<typeof base> = {}) => drawView({ ...base, ...over })

  it('runs the draw only with 64 people and all the teams or none', () => {
    expect(brief(view({ entries: 0 }))).toMatchObject({ step: 'setup', now: 'No entries yet.', main: null })
    expect(brief(view())).toEqual({ step: 'accepting', now: '58 of 64 spots are filled.', next: 'You run the draw once all 64 spots are filled.', main: 'Run the draw (off)', alt: null })
    expect(brief(view({ entries: 64 }))).toMatchObject({ next: 'You run the draw when you are ready.', main: 'Run the draw' })
    const partial = view({ entries: 64, teams: 12 })
    expect(brief(partial).main).toBe('Run the draw (off)')
    expect(partial.blockers).toEqual(['Load all 64 teams, or none. 12 are loaded now.'])
    expect(view({ entries: 64 }).main?.confirm).toContain('spot in the bracket')
    expect(view({ entries: 64, teams: 64 }).main?.confirm).toContain('a team at random')
  })

  it('after the draw: link the teams, play, finish', () => {
    expect(brief(view({ entries: 64, drawCompleted: true }))).toMatchObject({ step: 'playing', now: 'The draw is done. Everyone has a spot, but no team yet.', main: null })
    const games = [{ status: 'final' }, { status: 'scheduled' }]
    expect(brief(view({ drawCompleted: true, teamsLinked: true, games }))).toMatchObject({ now: '1 of 2 games is final.', main: 'Finish the pool (off)' })
    expect(brief(view({ drawCompleted: true, teamsLinked: true, games: [games[0], games[0]] }))).toMatchObject({ now: 'All 2 games are final.', main: 'Finish the pool' })
  })
})

describe('golf', () => {
  const base = { status: 'draft', archived: false, poolId: 'g1', lockAt: '2027-04-08T11:00:00Z', lastRoundScored: false }
  const view = (over: Partial<typeof base> = {}) => golfView({ ...base, ...over })
  it('opens from its setup page, locks by itself, and waits for the commissioner to finish it', () => {
    expect(view().main).toMatchObject({ kind: 'link', label: 'Go to setup', href: '/pools/g1/golf/setup' })
    expect(brief(view({ status: 'open' }))).toMatchObject({ step: 'accepting', next: 'It locks by itself: [2027-04-08T11:00:00Z].', main: null })
    expect(brief(view({ status: 'locked' }))).toMatchObject({ step: 'playing', main: 'Finish the pool (off)' })
    expect(brief(view({ status: 'locked', lastRoundScored: true }))).toMatchObject({ now: 'Round 4 scores are coming in.', next: 'Finish it when the last score looks right.', main: 'Finish the pool' })
    expect(brief(view({ status: 'completed' }))).toMatchObject({ step: 'finished', main: 'Archive' })
  })
})
