// 12-team College Football Playoff bracket: which teams can be picked in which slot.
// Pure module (no I/O, no React); imported by both server and client code.

export type Slot = 'R1A' | 'R1B' | 'R1C' | 'R1D' | 'QFA' | 'QFB' | 'QFC' | 'QFD' | 'SFA' | 'SFB' | 'F'
export type Round = 'bowl' | 'r1' | 'qf' | 'sf' | 'final'
export interface TeamSnap { id: string; abbr: string; name: string; rank: number | null; logo: string | null }
export type Seeds = Record<number, TeamSnap> // keys 1..12
export type SlotPicks = Partial<Record<Slot, string>> // slot -> team id (ESPN team id)

/** Dependency order: every slot comes after the slots that feed it. */
export const SLOTS: Slot[] = ['R1A', 'R1B', 'R1C', 'R1D', 'QFA', 'QFB', 'QFC', 'QFD', 'SFA', 'SFB', 'F']

type Quarter = 'A' | 'B' | 'C' | 'D'

// Seeds in each quarter: bye seed, then the two first-round seeds [higher, lower].
const QUARTERS: Record<Quarter, { bye: number; r1: [number, number] }> = {
  A: { bye: 1, r1: [8, 9] },
  B: { bye: 2, r1: [7, 10] },
  C: { bye: 3, r1: [6, 11] },
  D: { bye: 4, r1: [5, 12] },
}

const QUARTER_OF_SEED: Record<number, Quarter> = {}
for (const q of Object.keys(QUARTERS) as Quarter[]) {
  const { bye, r1 } = QUARTERS[q]
  for (const s of [bye, ...r1]) QUARTER_OF_SEED[s] = q
}

type Semi = 'SFA' | 'SFB'

// Each semifinal and the two quarters whose winners meet in it.
const SEMIS: Record<Semi, [Quarter, Quarter]> = { SFA: ['A', 'D'], SFB: ['B', 'C'] }

const SEMI_OF_QUARTER = {} as Record<Quarter, Semi>
for (const s of Object.keys(SEMIS) as Semi[]) for (const q of SEMIS[s]) SEMI_OF_QUARTER[q] = s

/**
 * How a pick list names a first-round game: `First Round · 5 vs 12`. The pairings are fixed by
 * the bracket, so this is right before any team is known. The one place that text is made
 * (the done screen, the my-entries page and the confirmation email all use it). null for a
 * slot that is not a first-round game.
 */
export function firstRoundLabel(slot: Slot): string | null {
  if (!slot.startsWith('R1')) return null
  const [high, low] = QUARTERS[slot.slice(-1) as Quarter].r1
  return `First Round · ${high} vs ${low}`
}

/**
 * How a playoff slot is named before ESPN has put a game in it (the row still has its placeholder
 * name and no kickoff): a first-round game by `firstRoundLabel`, a quarterfinal by its bye seed
 * (`Quarterfinal · 1 seed's game`), a semifinal by the bye seeds of the two quarters that feed it
 * (`Semifinal · 1 and 4 seeds' side`). Read from the bracket layout, so it is right before any
 * team is known. The one place that text is made: the bracket picker's headings, the pick lists
 * and the confirmation email all use it. null for the final, which needs no telling apart.
 */
export function placeholderSlotLabel(slot: Slot): string | null {
  switch (roundOf(slot)) {
    case 'r1':
      return firstRoundLabel(slot)
    case 'qf':
      return `Quarterfinal · ${QUARTERS[slot.slice(-1) as Quarter].bye} seed's game`
    case 'sf': {
      const [a, b] = SEMIS[slot as Semi].map(q => QUARTERS[q].bye).sort((x, y) => x - y)
      return `Semifinal · ${a} and ${b} seeds' side`
    }
    case 'final':
      return null
  }
}

export function roundOf(slot: Slot): 'r1' | 'qf' | 'sf' | 'final' {
  if (slot === 'F') return 'final'
  if (slot.startsWith('SF')) return 'sf'
  if (slot.startsWith('QF')) return 'qf'
  return 'r1'
}

export function seedsComplete(seeds: Partial<Seeds>): seeds is Seeds {
  const ids = new Set<string>()
  for (let n = 1; n <= 12; n++) {
    const id = seeds[n]?.id
    if (!id) return false
    ids.add(id)
  }
  return ids.size === 12
}

/** The two team ids that can be picked in `slot`, given earlier picks. null = not determined yet. */
export function slotTeams(slot: Slot, seeds: Seeds, picks: SlotPicks): [string | null, string | null] {
  const round = roundOf(slot)
  if (round === 'final') return [picks.SFA ?? null, picks.SFB ?? null]
  if (round === 'sf') {
    const [a, b] = SEMIS[slot as Semi]
    return [picks[`QF${a}` as Slot] ?? null, picks[`QF${b}` as Slot] ?? null]
  }
  const q = slot.slice(-1) as Quarter
  const { bye, r1 } = QUARTERS[q]
  if (round === 'qf') return [seeds[bye].id, picks[`R1${q}` as Slot] ?? null]
  return [seeds[r1[0]].id, seeds[r1[1]].id]
}

/** Drop every pick that is no longer one of its slot's two teams (cascades). Returns a new object. */
export function pruneBracket(seeds: Seeds, picks: SlotPicks): SlotPicks {
  const out: SlotPicks = { ...picks }
  for (const slot of SLOTS) {
    const pick = out[slot]
    if (pick === undefined) continue
    if (!slotTeams(slot, seeds, out).includes(pick)) delete out[slot]
  }
  return out
}

export function validateBracket(
  seeds: Seeds,
  picks: SlotPicks,
): { ok: true } | { ok: false; slot: Slot; reason: 'missing' | 'invalid' } {
  for (const slot of SLOTS) {
    const pick = picks[slot]
    if (!pick) return { ok: false, slot, reason: 'missing' }
    if (!slotTeams(slot, seeds, picks).includes(pick)) return { ok: false, slot, reason: 'invalid' }
  }
  return { ok: true }
}

/** Which slot an ESPN playoff event belongs to, from its round and whichever teams are known. */
export function slotForEvent(
  round: 'r1' | 'qf' | 'sf' | 'final',
  teamIds: string[],
  seeds: Partial<Seeds>,
): Slot | null {
  if (round === 'final') return 'F'
  const slots = new Set<Slot>()
  for (const id of teamIds) {
    const seed = Object.keys(seeds)
      .map(Number)
      .find((n) => seeds[n]?.id === id)
    const q = seed === undefined ? undefined : QUARTER_OF_SEED[seed]
    if (!q) return null
    if (round === 'sf') slots.add(SEMI_OF_QUARTER[q])
    else slots.add(`${round === 'r1' ? 'R1' : 'QF'}${q}` as Slot)
  }
  return slots.size === 1 ? [...slots][0] : null
}
