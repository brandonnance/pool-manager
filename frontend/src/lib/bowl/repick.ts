// Bowl Buster: who owes a pick after a game reopened, and who gets the notice. Pure: no I/O.
// The one rule for whether a pick counts is missingPicks (entry-rules.ts): its team_id is one of
// the game's two current teams. Here it is applied to reopened games only.

import { asTeam, type BowlGameRow } from './sync'

export interface Owed {
  entrantId: string; entryId: string; entryName: string
  gameId: string; gameLabel: string; reopenedAt: string
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Bowl rows that are included, not voided, have both teams, and have reopened_at set. Only these can be owed. */
export function reopenedGameIds(games: BowlGameRow[]): string[] {
  return games
    .filter(g => g.round === 'bowl' && g.included && !g.voided && !!g.reopened_at && !!asTeam(g.home_team) && !!asTeam(g.away_team))
    .map(g => g.id)
}

/** One Owed per entry per reopened game the entry has no counting pick for. Sorted by entrantId, entryId, gameId. */
export function owedPicks(args: {
  games: BowlGameRow[]
  entries: Array<{ id: string; entrant_id: string; entry_name: string }>
  picks: Array<{ entry_id: string; game_id: string; team_id: string }>
}): Owed[] {
  const ids = new Set(reopenedGameIds(args.games))
  const games = args.games.filter(g => ids.has(g.id))
  const picked = new Map<string, string>() // `${entry}|${game}` -> team
  for (const p of args.picks) picked.set(`${p.entry_id}|${p.game_id}`, p.team_id)

  const out: Owed[] = []
  for (const e of args.entries) {
    for (const g of games) {
      const home = asTeam(g.home_team)!
      const away = asTeam(g.away_team)!
      const pick = picked.get(`${e.id}|${g.id}`)
      if (pick === home.id || pick === away.id) continue
      out.push({
        entrantId: e.entrant_id, entryId: e.id, entryName: e.entry_name,
        gameId: g.id, gameLabel: `${g.name}: ${away.name} vs ${home.name}`, reopenedAt: g.reopened_at!,
      })
    }
  }
  return out.sort((a, b) => cmp(a.entrantId, b.entrantId) || cmp(a.entryId, b.entryId) || cmp(a.gameId, b.gameId))
}

export type NoticeMode = 'new' | 'all'

/** send: who to email now, in entrantId order. skipped: people who owe a pick but whose confirmation never went out. */
export function noticeTargets(args: {
  owed: Owed[]
  entrants: Array<{ id: string; active: boolean; confirmation_sent_at: string | null; repick_notice_sent_at: string | null }>
  mode: NoticeMode
}): { send: string[]; skipped: string[] } {
  const newest = new Map<string, number>() // entrant -> latest reopenedAt among what they owe
  for (const o of args.owed) newest.set(o.entrantId, Math.max(newest.get(o.entrantId) ?? -Infinity, Date.parse(o.reopenedAt)))

  const send: string[] = []
  const skipped: string[] = []
  for (const e of [...args.entrants].sort((a, b) => cmp(a.id, b.id))) {
    const latest = newest.get(e.id)
    if (!e.active || latest === undefined) continue
    if (!e.confirmation_sent_at) { skipped.push(e.id); continue }
    const stamped = e.repick_notice_sent_at ? Date.parse(e.repick_notice_sent_at) : null
    if (args.mode === 'all' || stamped === null || Number.isNaN(stamped) || stamped < latest) send.push(e.id)
  }
  return { send, skipped }
}
