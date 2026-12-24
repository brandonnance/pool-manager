/**
 * What waits for a pool's commissioner, for the top of the Overview tab. One function per pool type,
 * worked out from what the page already has and never stored. Pure, client-safe.
 */
import { confirmationStatus } from '@/lib/bowl/emails'
import { squaresOn, type GridSize } from '@/lib/squares/grid-size'
import type { PoolStep } from './pool-step'

export type PoolTabKey = 'overview' | 'entries' | 'games' | 'settings'

/** A filter the list on the Entries tab has, so "See who" shows only those people. */
export const ENTRY_FILTERS = ['unverified', 'unsent', 'owes', 'not_sent', 'never_opened'] as const
export type EntryFilter = (typeof ENTRY_FILTERS)[number]

export interface Need {
  text: string
  /** The button */
  action: string
  tab: PoolTabKey
  only?: EntryFilter
  /** Something is broken or about to be too late: first on the home page */
  urgent?: boolean
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const seeWho = (only: EntryFilter) => ({ action: 'See who', tab: 'entries' as const, only })

// ---- Every type whose players have no accounts ----

/** Someone opened an invite to help run the pool (`asked` in `pool-people.ts`). */
export function askedNeeds(step: PoolStep, asked: number): Need[] {
  if (step === 'finished' || asked === 0) return []
  return [{ text: `${count(asked, 'person', 'people')} asked to help run this pool.`, action: 'See who', tab: 'settings' }]
}

// ---- Squares ----

interface NamedSquare { participant_name: string | null; verified?: boolean | null }

/** A game that kicked off this long ago is over, overtime and delays included. */
const GAME_LENGTH_MS = 6 * 3_600_000

/** People with a square still to verify. A name is one person however it is typed, as in the list on the Grid tab. */
export function unverifiedPeople(squares: NamedSquare[]): number {
  return new Set(squares.filter((s) => s.participant_name && !s.verified).map((s) => s.participant_name!.toLowerCase())).size
}

export interface SquaresNeedsFacts {
  step: PoolStep
  hasLink: boolean
  numbersLocked: boolean
  gridSize: GridSize
  squares: NamedSquare[]
  games: Array<{ status: string | null; game_time?: string | null; included?: boolean | null }>
}

export function squaresNeeds({ step, hasLink, numbersLocked, gridSize, squares, games }: SquaresNeedsFacts, now: Date): Need[] {
  if (step === 'finished') return []
  const needs: Need[] = []
  if (!hasLink) needs.push({ text: 'The pool has no share link yet.', action: 'Set it up', tab: 'settings' })

  const named = squares.filter((s) => s.participant_name).length
  const open = squaresOn(gridSize) - named
  if (named === 0) needs.push({ text: 'The grid is empty.', action: 'Add names', tab: 'entries' })
  else if (!numbersLocked && open > 0) needs.push({ text: `${count(open, 'square is', 'squares are')} still open.`, action: 'See the grid', tab: 'entries' })

  const late = games.filter((g) => g.included !== false && g.status !== 'final' && g.game_time && now.getTime() - Date.parse(g.game_time) > GAME_LENGTH_MS).length
  if (late > 0) needs.push({ text: `${count(late, 'game should be over but has', 'games should be over but have')} no final score.`, action: 'See games', tab: 'games', urgent: true })

  const unverified = unverifiedPeople(squares)
  if (unverified > 0) needs.push({ text: `${count(unverified, 'person is', 'people are')} not verified.`, ...seeWho('unverified') })
  return needs
}

// ---- Bowl Buster ----

export interface BowlNeedsFacts {
  step: PoolStep
  /** What has to happen before entries can open (`StatusView.blockers`) */
  blockers: string[]
  games: Array<{ round: string; included: boolean; voided: boolean; pending_change: unknown }>
  syncError: string | null
  entrants: Array<{ confirmation_sent_at: string | null; confirmation_error: string | null; owes: number; entries: Array<{ verified: boolean }> }>
  picksLocked: boolean
}

export function bowlNeeds({ step, blockers, games, syncError, entrants, picksLocked }: BowlNeedsFacts): Need[] {
  if (step === 'finished') return []
  const needs: Need[] = blockers.map((text) => ({ text, action: 'See games', tab: 'games' }))

  // The rows the schedule card shows a held change on: a dropped bowl and a voided game have none
  const changed = games.filter((g) => g.pending_change && !g.voided && (g.round !== 'bowl' || g.included)).length
  if (changed > 0) needs.push({ text: `ESPN changed ${count(changed, 'game')}.`, action: 'Review', tab: 'games', urgent: true })
  if (syncError) needs.push({ text: 'The last check with ESPN failed.', action: 'See games', tab: 'games', urgent: true })

  const unsent = entrants.filter((e) => confirmationStatus(e) !== 'sent').length
  if (unsent > 0) needs.push({ text: `${count(unsent, 'confirmation email')} did not go out.`, ...seeWho('unsent'), urgent: true })
  const owing = picksLocked ? 0 : entrants.filter((e) => e.owes > 0).length
  if (owing > 0) needs.push({ text: `${count(owing, 'person owes', 'people owe')} a pick.`, ...seeWho('owes') })
  const unverified = entrants.flatMap((e) => e.entries).filter((e) => !e.verified).length
  if (unverified > 0) needs.push({ text: `${count(unverified, 'entry is', 'entries are')} not verified.`, ...seeWho('unverified') })
  return needs
}

// ---- NFL Desperation ----

/** A week is scored by the first visit after it ends, so a day is long enough to call it late. */
const WEEK_LATE_MS = 24 * 3_600_000

export interface DesperationNeedsFacts {
  step: PoolStep
  weeks: Array<{ week_number: number; last_kickoff_at: string | null; status: string }>
  players: Array<{ active: boolean; invite_sent_at: string | null; last_seen_at: string | null }>
}

export function desperationNeeds({ step, weeks, players }: DesperationNeedsFacts, now: Date): Need[] {
  if (step === 'finished') return []
  const needs: Need[] = []
  if (weeks.length === 0) needs.push({ text: 'Load the season schedule.', action: 'See games', tab: 'games' })
  for (const w of weeks) {
    if (w.status === 'final' || !w.last_kickoff_at || now.getTime() - Date.parse(w.last_kickoff_at) < WEEK_LATE_MS) continue
    needs.push({ text: `Week ${w.week_number} is over but has no final scores yet.`, action: 'See games', tab: 'games', urgent: true })
  }
  const unseen = players.filter((p) => p.active && !p.last_seen_at)
  const notSent = unseen.filter((p) => !p.invite_sent_at).length
  const neverOpened = unseen.length - notSent
  if (notSent > 0) needs.push({ text: `${count(notSent, 'player was', 'players were')} never emailed their link.`, ...seeWho('not_sent') })
  if (neverOpened > 0) needs.push({ text: `${count(neverOpened, 'player')} never opened their link.`, ...seeWho('never_opened') })
  return needs
}
