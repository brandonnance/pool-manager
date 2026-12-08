import nflFinal from './espn-summary-nfl-final.json'

interface SummaryCompetitor {
  team: Record<string, unknown>
  score: string
  linescores: Array<{ displayValue: string }>
}

/** The parts of an ESPN summary reply the squares mapper reads */
export interface SummaryReply {
  header: {
    id: string
    competitions: Array<{ competitors: SummaryCompetitor[]; status: Record<string, unknown> }>
  }
}

/** A fresh copy of the real NFL final (Rams 10, Chiefs 17: quarters 0-7-3-0 and 0-9-0-8). */
export function nflFinalReply(): SummaryReply {
  return structuredClone(nflFinal) as SummaryReply
}

/**
 * The NFL final as a live reply: ESPN's status with a period and clock, and only
 * the first `quarters` quarters played. Leave `period` out for a reply without one.
 */
export function liveNflReply(opts: { status: string; period?: number; clock?: string; quarters: number }): SummaryReply {
  const body = nflFinalReply()
  const comp = body.header.competitions[0]
  comp.status = { clock: 0, displayClock: opts.clock ?? '0:00', period: opts.period, type: { name: opts.status } }
  for (const c of comp.competitors) {
    c.linescores = c.linescores.slice(0, opts.quarters)
    c.score = String(c.linescores.reduce((sum, l) => sum + Number(l.displayValue), 0))
  }
  return body
}
