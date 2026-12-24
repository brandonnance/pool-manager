/**
 * What a pool's status strip says and offers: where things stand, what moves it on, the one button
 * that does it, and what has to happen first. One function per pool type. Pure, client-safe; the
 * step itself comes from `pool-step.ts`, and the buttons are carried out by `status-actions.ts`.
 */
import { openEntriesBlockers } from '@/lib/bowl/entry-rules'
import { countedScoreGames, type BowlGameRow, type BowlPoolRow } from '@/lib/bowl/sync'
import { gameDone } from '@/lib/bowl/scoring'
import { joinWeekFor, pickCurrentWeek } from '@/lib/desperation/schedule'
import { seasonOver } from '@/lib/desperation/playoff'
import type { NdWeek } from '@/lib/desperation/types'
import { gameCounts } from '@/lib/squares/bowl-season'
import { squaresOn, type GridSize } from '@/lib/squares/grid-size'
import { bowlStep, desperationStep, drawStep, squaresStep, storedStep, type PoolStep } from './pool-step'

/** A line of text. `at` is an instant: the strip shows it in the viewer's own time zone. */
export type StatusText = Array<string | { at: string }>

/** `reopen`: turn a Desperation join link back on (`open` takes the pool out of setup). */
export type StatusActionKind = 'lock' | 'open' | 'close' | 'reopen' | 'draw' | 'finish' | 'archive' | 'unarchive'

export interface StatusAction {
  kind: StatusActionKind
  label: string
  /** The dialog's text. null: nothing to warn about, so it happens at once. */
  confirm: string | null
  disabled?: boolean
}
export interface StatusLink { kind: 'link'; label: string; href: string; disabled?: undefined; confirm?: undefined }

export interface StatusView {
  step: PoolStep
  now: StatusText
  next: StatusText
  /** What has to happen before the main button works */
  blockers: string[]
  main: StatusAction | StatusLink | null
  alt: StatusAction | null
}

const DRAW_SPOTS = 64
const RIGHT_SCORE = 'Finish it when the last score looks right.'

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const isAre = (n: number) => (n === 1 ? 'is' : 'are')

function view(step: PoolStep, now: string | StatusText, next: string | StatusText, rest: Partial<Pick<StatusView, 'blockers' | 'main' | 'alt'>> = {}): StatusView {
  const text = (t: string | StatusText) => (typeof t === 'string' ? [t] : t)
  return { step, now: text(now), next: text(next), blockers: [], main: null, alt: null, ...rest }
}

const finishButton = (ready: boolean, confirm: string): StatusAction =>
  ({ kind: 'finish', label: 'Finish the pool', confirm: `${confirm} This cannot be undone.`, disabled: !ready })

function finishedView(archived: boolean, now = 'The pool is finished.'): StatusView {
  if (archived) {
    return view('finished', now, 'It is archived, so it no longer shows on your dashboard.', {
      alt: { kind: 'unarchive', label: 'Bring it back', confirm: null },
    })
  }
  return view('finished', now, 'Archive it when you no longer want it on your dashboard.', {
    main: { kind: 'archive', label: 'Archive', confirm: 'It leaves your dashboard. The public page keeps working, and you can bring it back any time.' },
  })
}

/** "12 of 46 games are final." and what that means for finishing, for the types that end when every game is final. */
function playingGames({ total, final }: { total: number; final: number }): { now: string; next: string; over: boolean } {
  const over = total > 0 && final === total
  if (total === 1) return { now: over ? 'The game is final.' : 'The game is not over yet.', next: over ? RIGHT_SCORE : 'You can finish it once the game is final.', over }
  return {
    now: over ? `All ${total} games are final.` : `${final} of ${total} games ${isAre(final)} final.`,
    next: over ? RIGHT_SCORE : `You can finish it once all ${total} games are final.`,
    over,
  }
}

// ---- Squares ----

export interface SquaresFacts {
  status: string
  archived: boolean
  numbersLocked: boolean
  gridSize: GridSize
  /** Squares with a name on them */
  named: number
  games: Array<{ status: string | null; game_time: string | null; included?: boolean | null }>
}

export function squaresView(pool: SquaresFacts, now: Date): StatusView {
  const step = squaresStep({ status: pool.status, numbersLocked: pool.numbersLocked, hasNames: pool.named > 0 })
  if (step === 'finished') return finishedView(pool.archived)
  if (step === 'setup') return view(step, 'No names are on the grid yet.', 'It opens by itself when the first name goes on the grid.')

  if (step === 'accepting') {
    const first = pool.games.filter((g) => g.included !== false && g.game_time).map((g) => g.game_time!).sort((a, b) => Date.parse(a) - Date.parse(b))[0]
    const next: StatusText = ['You draw the numbers, and that locks the grid.']
    if (first) next.push(...(Date.parse(first) > now.getTime() ? [' First game: ', { at: first }, '.'] : [' The first game has already started.']))
    const open = squaresOn(pool.gridSize) - pool.named
    return view(step, `${pool.named} of ${squaresOn(pool.gridSize)} squares are taken. The numbers are hidden.`, next, {
      main: {
        kind: 'lock', label: 'Lock the numbers',
        confirm: `This draws the numbers for everyone to see. They can never be drawn again.${open > 0 ? ` ${count(open, 'square')} ${isAre(open)} still open.` : ''}`,
      },
    })
  }

  const games = gameCounts(pool.games)
  const play = playingGames(games)
  const finish = finishButton(play.over, 'The winners are final and no more scores can be entered.')
  if (games.total === 0) return view(step, 'The numbers are locked. No games are added yet.', 'You can finish it once its games are added and final.', { main: finish })
  return view(step, play.now, play.next, { main: finish })
}

// ---- Bowl Buster ----

export interface BowlFacts {
  status: string
  archived: boolean
  bowlPool: BowlPoolRow
  games: BowlGameRow[]
  entryCount: number
  /** `BowlDashboardData.finish` (lib/data/bowl.ts) */
  finish: { over: boolean; headline: string | null; detail: string | null; open: string[] }
}

export function bowlView({ status, archived, bowlPool, games, entryCount, finish }: BowlFacts, now: Date): StatusView {
  const step = bowlStep(bowlPool, status, now)
  const winner = finish.headline ? [`${finish.headline}.`, finish.detail].filter(Boolean).join(' ') : null
  if (step === 'finished') return finishedView(archived, winner ?? undefined)

  const inSoFar = `${count(entryCount, 'entry', 'entries')} ${isAre(entryCount)} in.`
  const close: StatusAction = {
    kind: 'close', label: 'Close entries',
    confirm: `Nobody new can enter. ${bowlPool.allow_edits ? 'Everyone already in can still change their picks until the lock.' : 'Everyone already in keeps their entry.'}`,
  }

  if (step === 'setup') {
    if (bowlPool.entries_open) {
      return view(step, 'Entries are open, but no game has a kickoff time yet, so nobody can enter.', 'Press Check scores now, on the Games tab, to bring in the kickoff times.', { alt: close })
    }
    const blockers = openEntriesBlockers(bowlPool, games, now)
    return view(step, entryCount > 0 ? `Entries are closed for now. ${inSoFar}` : 'Nobody can enter yet.', 'You open it when the schedule and seeds are ready.', {
      blockers,
      main: {
        kind: 'open', label: 'Open entries', disabled: blockers.length > 0,
        confirm: entryCount > 0 ? 'People can enter again until the lock.' : 'People can start filling out sheets. The playoff seeds lock once the first entry is in.',
      },
    })
  }

  if (step === 'accepting') return view(step, inSoFar, ['It locks by itself when the first game kicks off: ', { at: bowlPool.lock_at! }, '.'], { alt: close })

  const button = finishButton(finish.over, 'Scores stop updating from ESPN, so wait until the final score is right.')
  if (!finish.over) {
    const counted = countedScoreGames(games)
    return view(
      step, playingGames({ total: counted.length, final: counted.filter(gameDone).length }).now,
      finish.open.length > 0 ? `Not over yet. Still open: ${finish.open.join(', ')}.` : 'You can finish it once every game is final.',
      { main: button },
    )
  }
  if (winner) return view(step, `Every game is final. ${winner}`, RIGHT_SCORE, { main: button })
  if (entryCount === 0) return view(step, 'Every game is final. No entries were in when picks locked.', RIGHT_SCORE, { main: button })
  return view(step, 'Every game is final.', 'The winner could not be read just now. Reload this page before you finish the pool.', { main: button })
}

// ---- NFL Desperation ----

export interface DesperationFacts {
  status: string
  archived: boolean
  weeks: NdWeek[]
  /** Active entries */
  players: number
  /** nd_pools.self_join_enabled: anyone with the link can join */
  selfJoin: boolean
  /** nd_pools.allow_midseason_join */
  lateJoin: boolean
  seasonWeek: number
  playoffWeek: number
}

export function desperationView(pool: DesperationFacts, now: Date): StatusView {
  const { status, archived, weeks, players, selfJoin, lateJoin, seasonWeek, playoffWeek } = pool
  const step = desperationStep(status, weeks, now)
  if (step === 'finished') return finishedView(archived, 'The season is over and the pool is finished.')

  if (step === 'setup') {
    // Stored 'open' with no schedule: the link starts working the moment the schedule is in
    if (status === 'open') return view(step, 'Nobody can join yet.', 'It opens by itself once the season schedule is loaded.', { blockers: ['Load the season schedule.'] })
    const noSchedule = weeks.length === 0
    return view(step, 'Nobody can join yet.', noSchedule ? 'You open it once the season schedule is loaded.' : 'You open it when you are ready to share the link.', {
      blockers: noSchedule ? ['Load the season schedule.'] : [],
      main: {
        kind: 'open', label: 'Open entries', disabled: noSchedule,
        confirm: selfJoin ? 'Anyone with the link can join.' : 'Only people you add yourself get in, because the share link is turned off.',
      },
    })
  }

  if (step === 'accepting') {
    const inSoFar = `${count(players, 'player')} ${isAre(players)} in.`
    const lock = { at: weeks.find((w) => w.week_number === 1)!.lock_at }
    if (!selfJoin) {
      return view(step, `${inSoFar} The share link takes nobody new, but you can still add people.`, ['Week 1 locks ', lock, '.'], {
        alt: { kind: 'reopen', label: 'Open entries again', confirm: 'Anyone with the link can join.' },
      })
    }
    return view(step, inSoFar, lateJoin ? ['Week 1 locks ', lock, '. Late players can still join after that.'] : ['Joining closes by itself when Week 1 locks: ', lock, '.'], {
      alt: { kind: 'close', label: 'Close entries', confirm: 'The share link takes nobody new. Everyone already in keeps playing, and you can still add people yourself.' },
    })
  }

  const over = seasonOver({ seasonWeek, playoffWeek, weeks })
  const main = finishButton(over, "Nobody can join after this. Everyone's private link, the board and the standings keep working.")
  if (over) return view(step, `Week ${playoffWeek} is final, so the season is over.`, RIGHT_SCORE, { main })

  const week = pickCurrentWeek(weeks, now)!
  const locked = now.getTime() >= Date.parse(week.lock_at)
  const place = `Week ${week.week_number} of ${playoffWeek}.`
  const late = selfJoin && lateJoin && joinWeekFor(weeks, now) !== null
  return view(
    step,
    locked ? `${place} This week's picks are locked.` : [`${place} Picks lock `, { at: week.lock_at }, '.'],
    `You can finish it once Week ${playoffWeek} is final.${late ? ' Late players can still join.' : ''}`,
    { main },
  )
}

// ---- March Madness blind draw ----

export interface DrawFacts {
  status: string
  archived: boolean
  entries: number
  /** Teams loaded so far */
  teams: number
  drawCompleted: boolean
  teamsLinked: boolean
  games: Array<{ status: string }>
}

export function drawView({ status, archived, entries, teams, drawCompleted, teamsLinked, games }: DrawFacts): StatusView {
  const step = drawStep({ status, drawCompleted, hasEntries: entries > 0 })
  if (step === 'finished') return finishedView(archived)
  if (step === 'setup') return view(step, 'No entries yet.', 'It opens by itself when you add the first person.')

  if (step === 'accepting') {
    const full = entries === DRAW_SPOTS
    const blockers = full && teams !== 0 && teams !== DRAW_SPOTS ? [`Load all ${DRAW_SPOTS} teams, or none. ${teams} ${isAre(teams)} loaded now.`] : []
    return view(step, `${entries} of ${DRAW_SPOTS} spots are filled.`, full ? 'You run the draw when you are ready.' : `You run the draw once all ${DRAW_SPOTS} spots are filled.`, {
      blockers,
      main: {
        kind: 'draw', label: 'Run the draw', disabled: !full || blockers.length > 0,
        confirm: teams === 0
          ? 'This gives every entry a random spot in the bracket. You link the real teams later. This cannot be undone.'
          : 'This gives every entry a team at random. This cannot be undone.',
      },
    })
  }

  if (!teamsLinked) {
    return view(step, 'The draw is done. Everyone has a spot, but no team yet.', 'Load the 64 teams, then link them. Both buttons are under Commissioner Tools.')
  }
  const play = playingGames({ total: games.length, final: games.filter((g) => g.status === 'final').length })
  return view(step, play.now, play.next, { main: finishButton(play.over, 'The standings are final and no more scores can be entered.') })
}

// ---- Golf ----

export interface GolfFacts {
  status: string
  archived: boolean
  poolId: string
  lockAt: string | null
  /** The tournament is marked completed, which the first round 4 score does */
  lastRoundScored: boolean
}

export function golfView({ status, archived, poolId, lockAt, lastRoundScored }: GolfFacts): StatusView {
  const step = storedStep(status)
  if (step === 'finished') return finishedView(archived)
  if (step === 'setup') {
    return view(step, 'Nobody can enter yet.', 'You open it from the setup page, once the tournament and tiers are set.', {
      main: { kind: 'link', label: 'Go to setup', href: `/pools/${poolId}/golf/setup` },
    })
  }
  if (step === 'accepting') return view(step, 'People can enter now.', lockAt ? ['It locks by itself: ', { at: lockAt }, '.'] : 'Set a lock time on the setup page.')
  return view(
    step, lastRoundScored ? 'Round 4 scores are coming in.' : 'The tournament is being played.',
    lastRoundScored ? RIGHT_SCORE : 'You can finish it once round 4 has scores.',
    { main: finishButton(lastRoundScored, 'The leaderboard stays up.') },
  )
}
