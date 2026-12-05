import { describe, it, expect } from 'vitest'
import { bowlEntryUrl, buildConfirmationInput, canResendNow, confirmationEmail, confirmationStatus } from '../emails'
import { SLOTS, type Seeds, type Slot, type TeamSnap } from '../bracket'
import type { SheetGame } from '../entry-rules'

const base = { poolName: 'Bowl Buster 2026', entryName: 'Hail Mary Hank', url: 'https://x.test/bowls/b/e/abc', lockAt: '2026-12-12T17:00:00.000Z',
  tiebreaker: 52, champion: 'Indiana', picks: [{ game: 'Pop-Tarts Bowl', team: 'BYU' }, { game: 'National Championship', team: 'Indiana' }] }

describe('confirmationEmail', () => {
  it('subject and contents', () => {
    const { subject, html } = confirmationEmail(base)
    expect(subject).toBe('Your Bowl Buster entry: Hail Mary Hank')
    for (const s of ['https://x.test/bowls/b/e/abc', 'Pop-Tarts Bowl', 'BYU', 'Indiana', '52', 'Dec 12', '11:00 AM']) expect(html).toContain(s)
  })
  it('escapes what people type', () => {
    const { subject, html } = confirmationEmail({ ...base, entryName: '<script>alert(1)</script>', poolName: 'A & B "Bowl"' })
    expect(html).not.toContain('<script>alert(1)</script>'); expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('A &amp; B &quot;Bowl&quot;')
    expect(subject).toBe('Your Bowl Buster entry: <script>alert(1)</script>')
  })
  it('url', () => expect(bowlEntryUrl('my-pool', 'a'.repeat(48))).toMatch(/\/bowls\/my-pool\/e\/a{48}$/))
})

describe('confirmationStatus', () => {
  const t = '2026-12-08T12:00:00Z'
  it('is failed when there is an error, even with an older sent time', () => {
    expect(confirmationStatus({ confirmation_sent_at: t, confirmation_error: 'boom' })).toBe('failed')
  })
  it('is failed when there is an error and no sent time', () => {
    expect(confirmationStatus({ confirmation_sent_at: null, confirmation_error: 'boom' })).toBe('failed')
  })
  it('is sent with a sent time and no error', () => {
    expect(confirmationStatus({ confirmation_sent_at: t, confirmation_error: null })).toBe('sent')
  })
  it('is never with neither', () => {
    expect(confirmationStatus({ confirmation_sent_at: null, confirmation_error: null })).toBe('never')
  })
})

describe('canResendNow', () => {
  const now = new Date('2026-12-08T12:00:00Z')
  it('refuses at 59 seconds, allows at 60, allows when never sent', () => {
    expect(canResendNow(new Date(now.getTime() - 59_000).toISOString(), now)).toBe(false)
    expect(canResendNow(new Date(now.getTime() - 60_000).toISOString(), now)).toBe(true)
    expect(canResendNow(null, now)).toBe(true)
  })
})

const team = (id: string, name: string): TeamSnap => ({ id, abbr: name.slice(0, 3), name, rank: null, logo: null })
const seeds = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, team(`t${i + 1}`, `Seed ${i + 1}`)])) as Seeds
const game = (id: string, name: string, slot: Slot | null, home: TeamSnap | null = null, away: TeamSnap | null = null): SheetGame => ({
  id, round: slot ? 'r1' : 'bowl', slot, name, kickoff_at: null, kickoff_tbd: false, home, away, odds_details: null,
})
const sheet = {
  poolName: 'P', lockAt: '2026-12-12T17:00:00.000Z', seeds,
  bowls: [game('b1', 'Alpha Bowl', null, team('x1', 'Ohio'), team('x2', 'Iowa')), game('b2', 'Beta Bowl', null, team('x3', 'Utah'), team('x4', 'Duke'))],
  playoff: SLOTS.map(s => game(`g-${s}`, `Game ${s}`, s)),
}
const fullPicks = [
  { gameId: 'b1', teamId: 'x2' }, { gameId: 'b2', teamId: 'x3' },
  ...SLOTS.map((s, i) => ({ gameId: `g-${s}`, teamId: `t${i + 1}` })),
]

describe('buildConfirmationInput', () => {
  it('lists bowls first, then the bracket in SLOTS order', () => {
    const out = buildConfirmationInput({ sheet, entryName: 'E', tiebreaker: 40, picks: fullPicks })
    const first = { R1A: '8 vs 9', R1B: '7 vs 10', R1C: '6 vs 11', R1D: '5 vs 12' } as const
    expect(out.picks.map(p => p.game)).toEqual([
      'Alpha Bowl', 'Beta Bowl',
      ...SLOTS.map(s => (s in first ? `First Round · ${first[s as keyof typeof first]}` : `Game ${s}`)),
    ])
    const labels = out.picks.map(p => p.game)
    expect(new Set(labels).size).toBe(labels.length)
    expect(out.picks.slice(0, 2).map(p => p.team)).toEqual(['Iowa', 'Utah'])
  })
  it('resolves later-round picks through the seeds when the game row has no teams', () => {
    const out = buildConfirmationInput({ sheet, entryName: 'E', tiebreaker: 40, picks: fullPicks })
    expect(out.picks.find(p => p.game === 'Game SFA')?.team).toBe('Seed 9')
  })
  it('champion is the team picked in slot F', () => {
    const out = buildConfirmationInput({ sheet, entryName: 'E', tiebreaker: 40, picks: fullPicks })
    expect(out.champion).toBe('Seed 11')
    expect(out.entryName).toBe('E'); expect(out.tiebreaker).toBe(40); expect(out.lockAt).toBe(sheet.lockAt)
  })
  it('never prints an id: an unresolvable pick is "Unknown team"', () => {
    const picks = fullPicks.map(p => (p.gameId === 'b1' || p.gameId === 'g-F' ? { ...p, teamId: 'zzz-raw-id' } : p))
    const out = buildConfirmationInput({ sheet, entryName: 'E', tiebreaker: 1, picks })
    expect(out.picks[0].team).toBe('Unknown team')
    expect(out.champion).toBe('Unknown team')
    expect(JSON.stringify(out)).not.toContain('zzz-raw-id')
  })
})
