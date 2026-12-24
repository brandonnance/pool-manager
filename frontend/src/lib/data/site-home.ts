/**
 * Everything on the super admin's home page: every pool on the site, what needs them, what is coming
 * up, and whether scores and emails are working. The rules are in `lib/pools/site-home.ts` and
 * `needs-you.ts`; this reads the facts.
 *
 * Uses the service-role client, so call it ONLY after checking that the viewer is a super admin. It
 * starts no ESPN sync and reads no Desperation pick, and no email address or private link is returned.
 */
import { createAdminClient } from '@/lib/supabase/admin'
import { confirmationStatus } from '@/lib/bowl/emails'
import { openEntriesBlockers } from '@/lib/bowl/entry-rules'
import { gameDone } from '@/lib/bowl/scoring'
import { countedScoreGames } from '@/lib/bowl/sync'
import type { NdWeek } from '@/lib/desperation/types'
import { readBowlPool } from '@/lib/data/bowl'
import { latestChanges, type LatestChange } from '@/lib/data/history'
import { isArchived } from '@/lib/pools/archive'
import { loadPoolSteps } from '@/lib/pools/load-steps'
import { askedNeeds, bowlNeeds, desperationNeeds, squaresNeeds } from '@/lib/pools/needs-you'
import { playersNeedNoAccount } from '@/lib/pools/pool-people'
import { bowlStep, desperationStep, squaresStep, storedStep, type PoolStep } from '@/lib/pools/pool-step'
import {
  bowlMoments, comingUp, desperationMoments, homeNeeds, joinNeeds, numbersNeed, squaresMoments,
  type HomeMoment, type HomeNeed, type Moment, type SiteNeed,
} from '@/lib/pools/site-home'
import { refreshesScoresOnView } from '@/lib/squares/event-types'
import { squaresOn, toGridSize } from '@/lib/squares/grid-size'

type Admin = ReturnType<typeof createAdminClient>
interface PoolRow { id: string; name: string; type: string; status: string; org_id: string; archived_at: string | null }

export interface HomePool {
  id: string
  name: string
  type: string
  status: string
  step: PoolStep
  /** "61 entries, 3 of 47 games final"; null when the pool could not be read */
  figures: string | null
  next: Moment | null
  /** Who runs it, the viewer first as "you" */
  runBy: string[]
  publicPath: string | null
}
export interface HomeOrg { id: string; name: string; admins: string[]; pools: HomePool[]; archived: Array<{ id: string; name: string }> }
/** One pool's last check with ESPN. `at` is null before the first one. */
export interface ScoreCheck { poolId: string; poolName: string; at: string | null; problem: boolean }
export interface SiteHome {
  needs: HomeNeed[]
  moments: HomeMoment[]
  orgs: HomeOrg[]
  scores: ScoreCheck[]
  unsentEmails: number
  /** Null when the history could not be read */
  changes: LatestChange[] | null
}

/** What one pool adds to the page. */
interface Facts {
  step: PoolStep
  figures: string | null
  needs: SiteNeed[]
  moments: Moment[]
  publicPath: string | null
  /** Left out for a pool whose scores are typed in */
  check?: Pick<ScoreCheck, 'at' | 'problem'>
  unsent?: number
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The rows, or an error that names what could not be read. Never an empty list in place of a failure. */
function must<T>(what: string, { data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error || data === null || data === undefined) throw new Error(`Home page: ${what} could not be read: ${error?.message ?? 'no rows'}`)
  return data
}

async function squaresFacts(admin: Admin, pool: PoolRow, now: Date): Promise<Facts> {
  const sq = must('squares pool', await admin.from('sq_pools')
    .select('id, public_slug, numbers_locked, grid_size, mode, event_type, scores_synced_at, scores_failed_at').eq('pool_id', pool.id).single())
  const [gamesRes, squaresRes] = await Promise.all([
    admin.from('sq_games').select('game_name, away_team, home_team, status, game_time, included').eq('sq_pool_id', sq.id),
    admin.from('sq_squares').select('participant_name, verified').eq('sq_pool_id', sq.id),
  ])
  const games = must('squares games', gamesRes)
  const squares = must('squares grid', squaresRes)
  const named = squares.filter((s) => s.participant_name).length
  const numbersLocked = sq.numbers_locked ?? false
  const gridSize = toGridSize(sq.grid_size)
  const step = squaresStep({ status: pool.status, numbersLocked, hasNames: named > 0 })
  return {
    step,
    figures: `${named} of ${squaresOn(gridSize)} squares filled`,
    needs: [...numbersNeed({ step, numbersLocked, games }, now), ...squaresNeeds({ step, hasLink: !!sq.public_slug, numbersLocked, gridSize, squares, games }, now)],
    moments: squaresMoments(games, now),
    publicPath: sq.public_slug && `/view/${sq.public_slug}`,
    check: refreshesScoresOnView(sq, pool.status) ? { at: sq.scores_synced_at, problem: !!sq.scores_failed_at && games.some((g) => g.status !== 'final') } : undefined,
  }
}

async function bowlFacts(admin: Admin, pool: PoolRow, now: Date): Promise<Facts> {
  const bowlPool = must('bowl pool', await admin.from('bowl_pools').select('*').eq('pool_id', pool.id).single())
  const { games, entryCount, entrants } = await readBowlPool(admin, bowlPool.id)
  const step = bowlStep(bowlPool, pool.status, now)
  const counted = countedScoreGames(games)
  return {
    step,
    figures: `${count(entryCount, 'entry', 'entries')}, ${counted.filter(gameDone).length} of ${counted.length} games final`,
    needs: bowlNeeds({
      step, games, entrants, syncError: bowlPool.last_sync_error, picksLocked: step === 'playing',
      blockers: step === 'setup' && !bowlPool.entries_open ? openEntriesBlockers(bowlPool, games, now) : [],
    }),
    moments: bowlMoments(bowlPool, games, now),
    publicPath: `/bowls/${bowlPool.public_slug}`,
    check: { at: bowlPool.last_synced_at, problem: !!bowlPool.last_sync_error },
    unsent: entrants.filter((e) => confirmationStatus(e) !== 'sent').length + entrants.filter((e) => e.repick_notice_error).length,
  }
}

async function desperationFacts(admin: Admin, pool: PoolRow, now: Date): Promise<Facts> {
  const nd = must('Desperation pool', await admin.from('nd_pools').select('id, public_slug, season_year').eq('pool_id', pool.id).single())
  const [weeksRes, playersRes, checkedRes] = await Promise.all([
    admin.from('nd_weeks').select('id, season_year, week_number, lock_at, first_kickoff_at, last_kickoff_at, status, finalized_at, sync_failed_at')
      .eq('season_year', nd.season_year).order('week_number'),
    admin.from('nd_entries').select('active, invite_sent_at, last_seen_at').eq('nd_pool_id', nd.id),
    admin.from('nd_games').select('last_synced_at').eq('season_year', nd.season_year)
      .order('last_synced_at', { ascending: false, nullsFirst: false }).limit(1),
  ])
  const weekRows = must('Desperation weeks', weeksRes)
  const weeks = weekRows as NdWeek[]
  const players = must('Desperation players', playersRes)
  const active = players.filter((p) => p.active)
  const step = desperationStep(pool.status, weeks, now)
  return {
    step,
    figures: count(active.length, 'player'),
    needs: desperationNeeds({ step, weeks, players }, now),
    moments: desperationMoments(weeks, now),
    publicPath: `/desperation/${nd.public_slug}`,
    check: { at: must('Desperation games', checkedRes)[0]?.last_synced_at ?? null, problem: weekRows.some((w) => w.status !== 'final' && !!w.sync_failed_at) },
    unsent: active.filter((p) => !p.invite_sent_at && !p.last_seen_at).length,
  }
}

/** Blind draw and golf: what their own pages need is on their own pages. */
async function otherFacts(admin: Admin, pool: PoolRow, now: Date): Promise<Facts> {
  const draw = pool.type === 'march_madness'
  const [steps, own] = await Promise.all([
    loadPoolSteps(admin, [pool], now),
    draw
      ? admin.from('mm_pools').select('id, public_slug').eq('pool_id', pool.id).single()
      : admin.from('gp_pools').select('id, public_slug').eq('pool_id', pool.id).single(),
  ])
  const { id, public_slug: slug } = must('pool details', own)
  const entries = must('entries', draw
    ? await admin.from('mm_entries').select('id').eq('mm_pool_id', id)
    : await admin.from('gp_entries').select('id').eq('pool_id', pool.id))
  return {
    step: steps.get(pool.id) ?? storedStep(pool.status),
    figures: count(entries.length, 'entry', 'entries'),
    needs: [],
    moments: [],
    publicPath: slug && (draw ? `/madness/${slug}` : `/pools/golf/${slug}`),
  }
}

const READERS: Record<string, typeof otherFacts> = { squares: squaresFacts, bowl_buster: bowlFacts, nfl_desperation: desperationFacts }

async function factsOf(admin: Admin, pool: PoolRow, now: Date): Promise<Facts> {
  try {
    return await (READERS[pool.type] ?? otherFacts)(admin, pool, now)
  } catch (e) {
    console.error('[site-home]', pool.id, e instanceof Error ? e.message : 'could not be read')
    return {
      step: storedStep(pool.status), figures: null, moments: [], publicPath: null,
      needs: [{ text: 'This pool could not be read just now.', action: 'Open the pool', tab: 'overview', urgent: true }],
    }
  }
}

export async function getSiteHome(viewerId: string, now: Date = new Date()): Promise<SiteHome> {
  const admin = createAdminClient()
  const [orgsRes, orgMembersRes, poolsRes, membersRes, profilesRes] = await Promise.all([
    admin.from('organizations').select('id, name'),
    admin.from('org_memberships').select('org_id, user_id, role').eq('role', 'admin'),
    admin.from('pools').select('id, name, type, status, org_id, archived_at').order('created_at', { ascending: false }),
    admin.from('pool_memberships').select('pool_id, user_id, role, status'),
    admin.from('profiles').select('id, display_name'),
  ])
  const pools: PoolRow[] = must('pools', poolsRes)
  const orgAdmins = must('organization admins', orgMembersRes)
  const members = must('pool members', membersRes)
  const names = new Map(must('people', profilesRes).map((p) => [p.id, p.display_name]))
  /** "you" first, then everyone else by name. */
  const people = (ids: string[]) => {
    const others = [...new Set(ids)].filter((id) => id !== viewerId).map((id) => names.get(id) || 'Someone with no name').sort((a, b) => a.localeCompare(b))
    return ids.includes(viewerId) ? ['you', ...others] : others
  }
  const adminsOf = (orgId: string) => orgAdmins.filter((m) => m.org_id === orgId).map((m) => m.user_id)

  const changes = latestChanges(admin, new Set(pools.map((p) => p.id))).catch((e) => {
    console.error('[site-home]', e instanceof Error ? e.message : 'the history could not be read')
    return null
  })

  const current = pools.filter((p) => !isArchived(p))
  const read = await Promise.all(current.map(async (pool) => {
    const facts = await factsOf(admin, pool, now)
    const waiting = members.filter((m) => m.pool_id === pool.id && m.status === 'pending').length
    const asked: SiteNeed[] = playersNeedNoAccount(pool.type) ? askedNeeds(facts.step, waiting) : joinNeeds(facts.step, waiting)
    const over = facts.step === 'finished'
    return { pool, facts: { ...facts, needs: [...asked, ...facts.needs], moments: over ? [] : facts.moments, check: over ? undefined : facts.check, unsent: over ? 0 : facts.unsent ?? 0 } }
  }))

  return {
    needs: homeNeeds(read.map(({ pool, facts }) => ({ pool, needs: facts.needs }))),
    moments: comingUp(read.map(({ pool, facts }) => ({ pool, moments: facts.moments }))),
    orgs: must('organizations', orgsRes).sort((a, b) => a.name.localeCompare(b.name)).map((org) => ({
      ...org,
      admins: people(adminsOf(org.id)),
      pools: read.filter(({ pool }) => pool.org_id === org.id).map(({ pool, facts }) => ({
        id: pool.id, name: pool.name, type: pool.type, status: pool.status,
        step: facts.step, figures: facts.figures, publicPath: facts.publicPath,
        next: [...facts.moments].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] ?? null,
        runBy: people([...adminsOf(org.id), ...members.filter((m) => m.pool_id === pool.id && m.role === 'commissioner' && m.status === 'approved').map((m) => m.user_id)]),
      })),
      archived: pools.filter((p) => p.org_id === org.id && isArchived(p)).map(({ id, name }) => ({ id, name })),
    })),
    scores: read.flatMap(({ pool, facts }) => (facts.check ? [{ poolId: pool.id, poolName: pool.name, ...facts.check }] : [])),
    unsentEmails: read.reduce((n, { facts }) => n + facts.unsent, 0),
    changes: await changes,
  }
}
