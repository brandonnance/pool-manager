/**
 * What the super admin's home page says about every pool at once: what needs them, and what is
 * coming up. Pure. The lines come from `needs-you.ts`, so this page and each pool's Overview tab
 * agree; `lib/data/site-home.ts` reads the facts.
 */
import type { Need } from './needs-you'
import type { PoolStep } from './pool-step'

/** A line only the home page has: it can carry a moment, and go to a page that is not a tab. */
export type SiteNeed = Need & { at?: string; page?: 'members' }

export interface PoolRef { id: string; name: string }

export interface HomeNeed {
  poolId: string
  poolName: string
  text: string
  /** An instant that ends the line, shown in the viewer's own zone */
  at: string | null
  action: string
  href: string
  urgent: boolean
}

function hrefOf(poolId: string, need: SiteNeed): string {
  const base = `/pools/${poolId}`
  if (need.page) return `${base}/${need.page}`
  if (need.tab === 'overview') return base
  return `${base}?tab=${need.tab}${need.only ? `&show=${need.only}` : ''}`
}

/** Every pool's lines in one list. Urgent lines first; otherwise in the order they came. */
export function homeNeeds(pools: Array<{ pool: PoolRef; needs: SiteNeed[] }>): HomeNeed[] {
  const all = pools.flatMap(({ pool, needs }) => needs.map((n) => ({
    poolId: pool.id, poolName: pool.name, text: n.text, at: n.at ?? null, action: n.action, href: hrefOf(pool.id, n), urgent: !!n.urgent,
  })))
  return [...all.filter((n) => n.urgent), ...all.filter((n) => !n.urgent)]
}

/** How long before the first game an unlocked grid becomes a warning. */
const NUMBERS_DUE_MS = 48 * 3_600_000

interface SquaresGame {
  status: string | null
  game_time?: string | null
  included?: boolean | null
}

const countsIn = <G extends SquaresGame>(g: G): g is G & { game_time: string } => g.included !== false && !!g.game_time
const byTime = (a: { at: string }, b: { at: string }) => Date.parse(a.at) - Date.parse(b.at)

/** Nobody has numbers until the commissioner locks the grid. The pool's own page says this on its status strip. */
export function numbersNeed({ step, numbersLocked, games }: { step: PoolStep; numbersLocked: boolean; games: SquaresGame[] }, now: Date): SiteNeed[] {
  if (step === 'finished' || numbersLocked) return []
  const first = games.filter(countsIn).map((g) => ({ at: g.game_time })).sort(byTime)[0]?.at
  if (!first) return []
  const wait = Date.parse(first) - now.getTime()
  if (wait > NUMBERS_DUE_MS) return []
  const go = { action: 'Open the pool', tab: 'overview' as const, urgent: true }
  return wait > 0
    ? [{ text: 'The numbers are not locked. First game:', at: first, ...go }]
    : [{ text: 'The first game has started and the numbers are not locked.', ...go }]
}

/** Blind draw and golf: people who asked to play and wait for a yes. */
export function joinNeeds(step: PoolStep, waiting: number): SiteNeed[] {
  if (step === 'finished' || waiting === 0) return []
  return [{ text: `${waiting} ${waiting === 1 ? 'person' : 'people'} asked to join.`, action: 'See who', tab: 'overview', page: 'members' }]
}

// ---- Coming up ----

export interface Moment { at: string; text: string }
export interface HomeMoment extends Moment { poolId: string; poolName: string }

const SHOWN = 6
const ahead = (at: string | null | undefined, now: Date): at is string => !!at && Date.parse(at) > now.getTime()
const known = (team: string | null | undefined) => !!team && team !== 'TBD'

export function squaresMoments(
  games: Array<SquaresGame & { game_name: string; away_team: string | null; home_team: string | null }>, now: Date,
): Moment[] {
  const counted = games.filter(countsIn)
  const next = counted.filter((g) => g.status === 'scheduled' && ahead(g.game_time, now))
    .sort((a, b) => Date.parse(a.game_time) - Date.parse(b.game_time))[0]
  if (!next) return []
  const name = known(next.away_team) && known(next.home_team) ? `${next.away_team} at ${next.home_team}` : next.game_name
  const started = counted.some((g) => !ahead(g.game_time, now))
  return [{ at: next.game_time, text: started ? name : `First game: ${name}` }]
}

interface BowlGame {
  name: string
  round: string
  kickoff_at: string | null
  /** ESPN has the day but not the time: the stored clock is a stand-in */
  kickoff_tbd: boolean
  status: string
  included: boolean
  voided: boolean
  away_team: unknown
  home_team: unknown
}

const teamName = (team: unknown) => (team as { name?: string } | null)?.name

export function bowlMoments(pool: { lock_at: string | null }, games: BowlGame[], now: Date): Moment[] {
  const moments: Moment[] = []
  if (ahead(pool.lock_at, now)) moments.push({ at: pool.lock_at, text: 'Picks lock' })
  const next = games
    .filter((g) => g.included && !g.voided && !g.kickoff_tbd && g.status === 'scheduled' && ahead(g.kickoff_at, now))
    .sort((a, b) => Date.parse(a.kickoff_at!) - Date.parse(b.kickoff_at!))[0]
  if (next) {
    const [away, home] = [teamName(next.away_team), teamName(next.home_team)]
    moments.push({ at: next.kickoff_at!, text: next.round !== 'bowl' && away && home ? `${next.name}: ${away} at ${home}` : next.name })
  }
  return moments
}

export function desperationMoments(
  weeks: Array<{ week_number: number; first_kickoff_at: string | null; lock_at: string | null }>, now: Date,
): Moment[] {
  const inOrder = [...weeks].sort((a, b) => a.week_number - b.week_number)
  const start = inOrder.find((w) => ahead(w.first_kickoff_at, now))
  const lock = inOrder.find((w) => ahead(w.lock_at, now))
  return [
    ...(start ? [{ at: start.first_kickoff_at!, text: `Week ${start.week_number} starts` }] : []),
    ...(lock ? [{ at: lock.lock_at!, text: `Week ${lock.week_number} picks lock` }] : []),
  ]
}

export function comingUp(pools: Array<{ pool: PoolRef; moments: Moment[] }>): HomeMoment[] {
  return pools
    .flatMap(({ pool, moments }) => moments.map((m) => ({ ...m, poolId: pool.id, poolName: pool.name })))
    .sort(byTime)
    .slice(0, SHOWN)
}
