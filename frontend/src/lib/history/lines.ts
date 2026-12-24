/**
 * The change history in words. Pure: rows of `audit_log` (written by the database's
 * `record_change()`, see docs/migrations/2026-12-17-change-history.sql) in, sentences out.
 *
 * A row is one save, which can cover many things (40 names added at once). A run of the same save
 * on different people (one Verified box after another) reads as one line, and so does everything
 * deleted along with a pool. A change with no words here is not shown: give a newly recorded column
 * its words in this file. No email address goes in a sentence, only under it.
 */
import { countsEveryScore, momentsInWords, winMoments } from '@/lib/squares/win-moments'
import { pickListNames } from './names'

type Values = Record<string, unknown>

/** One row of `audit_log`. */
export interface HistoryRow {
  id: string
  created_at: string
  actor_user_id: string | null
  actor_name: string | null
  action: 'insert' | 'update' | 'delete'
  entity_table: string
  org_id: string | null
  org_name: string | null
  pool_id: string | null
  pool_name: string | null
  /** The recorded columns of each thing changed, at most 100, in the same order in both */
  before: Values[] | null
  after: Values[] | null
  /** How many things changed, however many were kept */
  row_count: number
}

export interface HistoryDetail { item: string | null; field: string | null; from: string | null; to: string | null }

export interface HistoryLine {
  id: string
  at: string
  who: string
  whoId: string | null
  /** Reads on from the name: "locked the numbers" */
  text: string
  /** The pool, else the organization, else the whole site */
  place: string
  poolId: string | null
  details: HistoryDetail[]
}

/** One thing before and after. */
interface Pair { b: Values; a: Values }

/** What a row says. With `many`, a run of them is one line: the names and the counts add up. */
interface Run { many: string; names: Array<string | null>; count: number; say: (count: number, names: string) => string }
type Said = { text: string } | Run

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const differs = ({ b, a }: Pair, column: string) => column in b && column in a && JSON.stringify(b[column]) !== JSON.stringify(a[column])

/** Text that goes on with ": Ann, Bob and 2 more" when there are names to give. */
const listed = (text: string, names: string) => (names ? `${text}: ${names}` : text)

const TYPE_NAMES: Record<string, string> = {
  squares: 'Squares', golf: 'Golf', march_madness: 'March Madness', nfl_desperation: 'NFL Desperation', bowl_buster: 'Bowl Buster',
}

const teamName = (v: unknown) => str(v) ?? str((v as Values | null)?.name)
const teams = (g: Values) => {
  const [away, home] = [teamName(g.away_team), teamName(g.home_team)]
  return away && home && (away !== 'TBD' || home !== 'TBD') ? `${away} at ${home}` : null
}
const squaresGame = (g: Values) => teams(g) ?? str(g.game_name) ?? 'a game'
const scoreOf = (g: Values) => (g.away_score != null && g.home_score != null ? `${g.away_score}–${g.home_score}` : null)
const playerName = (p: Values) => str(p.display_name) ?? str(p.name)

interface Context { row: HistoryRow; pairs: Pair[]; who: string | null }

/** The sentence, or null for a change not worth a line. */
const SAY: Record<string, (c: Context) => Said | null> = {
  pools({ row, pairs: [p] }) {
    if (row.action === 'insert') return { text: 'created this pool' }
    if (row.action === 'delete') return { text: 'deleted this pool' }
    if (differs(p, 'org_id')) return { text: `moved this pool to ${row.org_name ?? 'another organization'}` }
    if (differs(p, 'name')) return { text: `renamed this pool from "${p.b.name}" to "${p.a.name}"` }
    if (differs(p, 'archived_at')) return { text: p.a.archived_at ? 'archived this pool' : 'took this pool out of the archive' }
    if (!differs(p, 'status')) return null
    if (p.a.status === 'completed') return { text: 'finished this pool' }
    // The clock opens and locks a golf pool, through whoever happens to be looking at it
    if (p.a.type === 'golf') return null
    return { text: p.a.status === 'locked' ? 'locked this pool' : p.a.status === 'open' ? 'opened this pool' : 'changed the step of this pool' }
  },

  organizations({ row, pairs: [p] }) {
    if (row.action === 'insert') return { text: 'created this organization' }
    if (row.action === 'delete') return { text: 'deleted this organization' }
    return { text: `renamed this organization from "${p.b.name}" to "${p.a.name}"` }
  },

  org_memberships({ row, pairs: [p], who }) {
    const name = str(p.a.user_name) ?? str(p.b.user_name) ?? 'someone'
    const self = name === who
    if (row.action === 'delete') return { text: self ? 'left the organization' : `removed ${name} from the organization` }
    if (p.a.role === 'admin') return { text: self ? 'became an organization admin' : `made ${name} an organization admin` }
    if (row.action === 'update') return { text: `took ${name} off the organization admins` }
    return { text: self ? 'joined the organization' : `added ${name} to the organization` }
  },

  pool_memberships({ row, pairs: [p], who }) {
    const name = str(p.a.user_name) ?? str(p.b.user_name) ?? 'someone'
    const self = name === who
    if (row.action === 'delete') {
      if (self) return { text: 'left' }
      return { text: p.b.role === 'commissioner' ? `removed ${name} as a commissioner` : p.b.status === 'pending' ? `turned down ${name}` : `removed ${name}` }
    }
    if (self && p.a.status === 'pending') return { text: 'asked to join' }
    if (p.a.status === 'rejected') return { text: `turned down ${name}` }
    if (p.a.role === 'commissioner') return { text: self ? 'became a commissioner' : `made ${name} a commissioner` }
    if (row.action === 'update') return { text: p.b.role === 'commissioner' ? `removed ${name} as a commissioner` : `approved ${name}` }
    return { text: self ? 'joined' : `added ${name}` }
  },

  join_links: ({ row }) => ({ text: row.action === 'insert' ? 'made an invite link' : 'turned off an invite link' }),

  profiles({ row, pairs: [p] }) {
    if (row.action === 'delete') return { text: playerName(p.b) ? `deleted ${playerName(p.b)}'s account` : 'deleted an account with no name' }
    const name = playerName(p.a) ?? 'someone'
    if (differs(p, 'deactivated_at')) return { text: p.a.deactivated_at ? `deactivated ${name}'s account` : `turned ${name}'s account back on` }
    return { text: p.a.is_super_admin ? `made ${name} a super admin` : `took ${name} off the super admins` }
  },

  site_settings({ pairs: [p] }) {
    if (p.a.key !== 'enabled_pool_types') return null
    const [old, now] = [(p.b.value ?? {}) as Values, (p.a.value ?? {}) as Values]
    const turned = (on: boolean) => Object.keys(now).filter((t) => !!now[t] === on && !!old[t] !== on).map((t) => TYPE_NAMES[t] ?? t)
    const parts = [['on', turned(true)], ['off', turned(false)]].filter(([, types]) => types.length > 0)
    if (parts.length === 0) return null
    return { text: `${parts.map(([way, types]) => `turned ${way} ${pickListNames(types as string[])}`).join(' and ')} for new pools` }
  },

  sq_pools({ pairs: [p] }) {
    if (differs(p, 'numbers_locked')) return { text: p.a.numbers_locked ? 'locked the numbers' : 'unlocked the numbers' }
    if (differs(p, 'reverse_scoring')) return { text: `turned ${p.a.reverse_scoring ? 'on' : 'off'} reverse scoring` }
    if (differs(p, 'win_moments') || differs(p, 'scoring_mode')) {
      const row = p.a as { scoring_mode: string | null; win_moments: string[] }
      return { text: `set when winners are picked: ${momentsInWords(winMoments(row), countsEveryScore(row.scoring_mode))}` }
    }
    return { text: 'changed the public address' }
  },

  sq_squares({ pairs, row }) {
    const before = pairs.map(({ b }) => str(b.participant_name))
    const after = pairs.map(({ a }) => str(a.participant_name))
    const was = before.filter(Boolean)
    const is = after.filter(Boolean)
    const all = (n: number) => (n === pairs.length ? row.row_count : n)
    if (is.length > 0 && was.length === 0) {
      return { many: 'filled', names: is, count: all(is.length), say: (n, names) => `filled ${num(n, 'square')}: ${names}` }
    }
    if (was.length > 0 && is.length === 0) {
      return { many: 'emptied', names: was, count: all(was.length), say: (n, names) => `emptied ${num(n, 'square')}: ${names}` }
    }
    const renamed = pairs.filter((_, i) => before[i] !== after[i]).length
    if (renamed > 0) {
      const [from, to] = [new Set(was), new Set(is)]
      const one = from.size === 1 && to.size === 1 && was.length === is.length
      return { text: `changed ${num(all(renamed), 'square')}${one ? ` from ${was[0]} to ${is[0]}` : ''}` }
    }
    const ticked = pairs.filter((p) => differs(p, 'verified'))
    if (ticked.length === 0) return null
    const on = !!ticked[0].a.verified
    return {
      many: `verified ${on}`, names: ticked.map(({ a }) => str(a.participant_name)), count: all(ticked.length),
      say: (n, names) => listed(`marked ${num(n, 'square')} ${on ? '' : 'not '}verified`, names),
    }
  },

  sq_games({ row, pairs }) {
    const [p] = pairs
    const name = squaresGame(p.a)
    if (row.action === 'insert') return { text: row.row_count === 1 ? `added ${name}` : `added ${num(row.row_count, 'game')}` }
    if (row.action === 'delete') return { text: row.row_count === 1 ? `removed ${squaresGame(p.b)}` : `removed ${num(row.row_count, 'game')}` }
    const score = scoreOf(p.a)
    if (differs(p, 'included')) return { text: p.a.included ? `put ${name} back in` : `left out ${name}` }
    if (differs(p, 'home_team') || differs(p, 'away_team')) return { text: `set the teams of ${str(p.a.game_name) ?? 'a game'}: ${name}` }
    if (differs(p, 'status') && p.a.status === 'final') return { text: `marked ${name} final${score ? `, ${score}` : ''}` }
    if (differs(p, 'status') && p.b.status === 'final') return { text: `reopened ${name}` }
    if (differs(p, 'home_score') || differs(p, 'away_score')) return { text: score ? `changed the score of ${name} to ${score}` : `cleared the score of ${name}` }
    return { text: differs(p, 'status') ? `marked ${name} ${p.a.status === 'in_progress' ? 'in progress' : 'not started'}` : `changed the scores by quarter of ${name}` }
  },

  bowl_pools({ pairs: [p] }) {
    if (differs(p, 'entries_open')) return { text: p.a.entries_open ? 'opened entries' : 'closed entries' }
    if (differs(p, 'allow_edits')) return { text: p.a.allow_edits ? 'let people edit their picks' : 'stopped people editing their picks' }
    if (differs(p, 'seeds_confirmed') && p.a.seeds_confirmed) return { text: 'confirmed the playoff seeds' }
    return { text: 'changed the playoff seeds' }
  },

  bowl_games({ pairs: [p] }) {
    const name = str(p.a.name) ?? teams(p.a) ?? 'a game'
    if (differs(p, 'voided')) return { text: p.a.voided ? `voided ${name}` : `took back the void on ${name}` }
    if (differs(p, 'included')) return { text: p.a.included ? `added ${name}` : `dropped ${name}` }
    if (differs(p, 'home_team') || differs(p, 'away_team')) return { text: `changed the teams of ${name} to ${teams(p.a) ?? 'not known yet'}` }
    return { text: p.a.espn_event_id ? `matched ${name} to an ESPN game` : `unmatched ${name} from its ESPN game` }
  },

  bowl_entries({ row, pairs }) {
    const names = pairs.map(({ b, a }) => str(a.entry_name) ?? str(b.entry_name))
    if (row.action === 'delete') return { many: 'removed', names, count: row.row_count, say: (n, list) => listed(`removed ${num(n, 'entry', 'entries')}`, list) }
    const on = !!pairs[0].a.verified
    return { many: `verified ${on}`, names, count: row.row_count, say: (n, list) => listed(`marked ${num(n, 'entry', 'entries')} ${on ? '' : 'not '}verified`, list) }
  },

  bowl_entrants: (c) => person(c, 'confirmation_sent_at'),
  nd_entries: (c) => person(c, 'invite_sent_at'),

  nd_pools({ pairs: [p] }) {
    if (differs(p, 'self_join_enabled')) return { text: p.a.self_join_enabled ? 'let new people join' : 'stopped new people joining' }
    return { text: p.a.allow_midseason_join ? 'allowed joining after the season starts' : 'stopped joining after the season starts' }
  },
}

/** Someone who plays from a private link. `sentAt` is the column that moves when it is emailed. */
function person({ row, pairs }: Context, sentAt: string): Said | null {
  const [p] = pairs
  const names = pairs.map(({ b, a }) => playerName(a) ?? playerName(b))
  const several = (many: string, text: (n: number) => string): Said => ({ many, names, count: row.row_count, say: (n, list) => listed(text(n), list) })
  if (row.action === 'insert') return several('added', (n) => `added ${num(n, 'person', 'people')}`)
  if (row.action === 'delete') return several('removed', (n) => `removed ${num(n, 'person', 'people')}`)
  if (differs(p, 'active')) return several(`active ${p.a.active}`, (n) => `turned ${p.a.active ? 'back on' : 'off'} ${num(n, 'private link')}`)
  if (differs(p, 'email')) return { text: `fixed the email address of ${names[0] ?? 'someone'}` }
  const [old, now] = [playerName(p.b), playerName(p.a)]
  if (old !== now) return { text: old ? `renamed ${old} to ${now ?? 'no name'}` : `named someone ${now}` }
  return p.a[sentAt] ? several('emailed', (n) => `emailed ${num(n, 'private link')} again`) : null
}

// ---- Old and new values ----

const YES_NO = (v: unknown) => (v ? 'Yes' : 'No')
const PLAIN = (v: unknown) => (v === null || v === undefined || v === '' ? 'None' : String(v))
const GAME_STATUS: Record<string, string> = { scheduled: 'Not started', in_progress: 'In progress', final: 'Final' }
const STEP: Record<string, string> = { draft: 'Setting up', open: 'Open', locked: 'Locked', completed: 'Finished' }

type Field = [column: string, label: string | ((p: Pair) => string), show: (v: unknown) => string]
const side = (which: 'home_team' | 'away_team', fallback: string, part = '') => ({ a }: Pair) => `${teamName(a[which]) ?? fallback}${part}`
const points = (column: string, part: string): Field[] => [
  [`${column}away_score`, side('away_team', 'Away team', part), PLAIN],
  [`${column}home_score`, side('home_team', 'Home team', part), PLAIN],
]

/** What to call each value under a line. A column left out has nothing to add to the sentence. */
const FIELDS: Record<string, Field[]> = {
  pools: [['name', 'Name', PLAIN], ['status', 'Step', (v) => STEP[String(v)] ?? PLAIN(v)]],
  organizations: [['name', 'Name', PLAIN]],
  sq_pools: [['public_slug', 'Public address', PLAIN]],
  sq_squares: [['participant_name', 'Name', PLAIN], ['verified', 'Verified', YES_NO]],
  sq_games: [
    ['away_team', 'Away team', PLAIN], ['home_team', 'Home team', PLAIN], ['status', 'Game', (v) => GAME_STATUS[String(v)] ?? PLAIN(v)],
    ...points('q1_', ', 1st quarter'), ...points('halftime_', ', halftime'), ...points('q3_', ', 3rd quarter'), ...points('', ''),
  ],
  bowl_games: [['away_team', 'Away team', (v) => teamName(v) ?? 'None'], ['home_team', 'Home team', (v) => teamName(v) ?? 'None'], ['void_reason', 'Reason', PLAIN]],
  bowl_entries: [['verified', 'Verified', YES_NO]],
  bowl_entrants: [['name', 'Name', PLAIN], ['email', 'Email', PLAIN]],
  nd_entries: [['display_name', 'Name', PLAIN], ['email', 'Email', PLAIN]],
}

const ITEM: Record<string, (v: Values) => string | null> = {
  sq_squares: (v) => [str(v.participant_name), `row ${Number(v.row_index) + 1}, column ${Number(v.col_index) + 1}`].filter(Boolean).join(', ').replace(/^row/, 'Row'),
  sq_games: squaresGame,
  bowl_games: (v) => str(v.name) ?? teams(v),
  bowl_entries: (v) => str(v.entry_name),
  bowl_entrants: (v) => [str(v.name), str(v.email)].filter(Boolean).join(', ') || null,
  nd_entries: (v) => [str(v.display_name), str(v.email)].filter(Boolean).join(', ') || null,
}

function detailsOf(row: HistoryRow, pairs: Pair[]): HistoryDetail[] {
  const { entity_table: table } = row
  if (row.action !== 'update') {
    const item = ITEM[table]
    return item ? pairs.map(({ b, a }) => ({ item: item(row.action === 'insert' ? a : b), field: null, from: null, to: null })) : []
  }
  return pairs.flatMap((p) => {
    // A name that is itself what changed, or an address, is said once: on the side of the change
    const named = table === 'bowl_entrants' || table === 'nd_entries' ? playerName(p.a) : ITEM[table]?.(p.a) ?? null
    return (FIELDS[table] ?? []).filter(([column]) => differs(p, column)).map(([column, label, show]) => ({
      item: named, field: typeof label === 'string' ? label : label(p), from: column === 'void_reason' ? null : show(p.b[column]), to: show(p.a[column]),
    }))
  })
}

// ---- One line for one thing done ----

/** The boxes of a run are ticked within this long of each other. */
const RUN_MS = 10 * 60_000
/** Everything a delete button clears, or a new pool starts with, is written within this long. */
const TOGETHER_MS = 60_000

const PARTS: Record<string, string> = {
  pool_memberships: 'People who ran it', org_memberships: 'People in it', join_links: 'Invite links', sq_squares: 'Squares', sq_games: 'Games',
  bowl_entries: 'Entries', bowl_entrants: 'People', nd_entries: 'People',
}

const apart = (x: HistoryRow, y: HistoryRow) => Math.abs(Date.parse(x.created_at) - Date.parse(y.created_at))

/** Whether `row` is only part of `whole`: what a deletion cleared first, or the games a new pool starts with. */
function partOf(row: HistoryRow, whole: HistoryRow): boolean {
  if (row === whole || row.action !== whole.action || row.actor_user_id !== whole.actor_user_id || apart(row, whole) > TOGETHER_MS) return false
  const ofPool = whole.entity_table === 'pools' && row.entity_table !== 'pools' && row.pool_id === whole.pool_id
  if (whole.action === 'insert') return ofPool && row.entity_table === 'sq_games'
  return whole.action === 'delete' && (ofPool || (whole.entity_table === 'organizations' && row.org_id === whole.org_id))
}

const wentWith = (parts: HistoryRow[]): HistoryDetail[] => parts.map((r) => ({
  item: 'Deleted with it', from: null,
  ...(r.entity_table === 'pools' ? { field: 'Pool', to: r.pool_name } : { field: PARTS[r.entity_table] ?? 'Other', to: String(r.row_count) }),
}))

/** A sign-in name, or the first half of an address when the account has none. */
const whoOf = (row: HistoryRow) => row.actor_name?.split('@')[0] || 'Someone'

/** Rows newest first in, lines newest first out. */
export function historyLines(rows: HistoryRow[]): HistoryLine[] {
  const wholes = rows.filter((r) => (r.entity_table === 'pools' || r.entity_table === 'organizations') && r.action !== 'update')
  const partsOf = new Map<HistoryRow, HistoryRow[]>()
  const alone = rows.filter((row) => {
    // The largest thing it is part of: an organization before one of its pools
    const whole = wholes.filter((w) => partOf(row, w)).sort((x) => (x.entity_table === 'organizations' ? -1 : 1))[0]
    if (whole) partsOf.set(whole, [...(partsOf.get(whole) ?? []), row])
    return !whole
  })

  const lines: HistoryLine[] = []
  let run: { last: HistoryRow; said: Run; line: HistoryLine } | null = null
  for (const row of alone) {
    const pairs = Array.from({ length: Math.max(row.before?.length ?? 0, row.after?.length ?? 0) }, (_, i) => ({ b: row.before?.[i] ?? {}, a: row.after?.[i] ?? {} }))
    const said = pairs.length > 0 ? SAY[row.entity_table]?.({ row, pairs, who: row.actor_name }) ?? null : null
    if (!said) continue
    const details = row.action === 'delete' && partsOf.has(row) ? wentWith(partsOf.get(row)!) : detailsOf(row, pairs)

    if (run && 'many' in said && said.many === run.said.many && apart(run.last, row) <= RUN_MS
      && row.entity_table === run.last.entity_table && row.actor_user_id === run.last.actor_user_id && row.pool_id === run.last.pool_id) {
      const joined: Run = { ...run.said, names: [...run.said.names, ...said.names], count: run.said.count + said.count }
      run.line.text = joined.say(joined.count, pickListNames(joined.names))
      run.line.details.push(...details)
      run = { last: row, said: joined, line: run.line }
      continue
    }

    const line: HistoryLine = {
      id: row.id, at: row.created_at, who: whoOf(row), whoId: row.actor_user_id,
      text: 'many' in said ? said.say(said.count, pickListNames(said.names)) : said.text,
      place: row.pool_name ?? row.org_name ?? 'Whole site', poolId: row.pool_id, details: [...details],
    }
    lines.push(line)
    run = 'many' in said ? { last: row, said, line } : null
  }
  return lines
}
