import { describe, it, expect } from 'vitest'
import { bowlEntryUrl, buildConfirmationInput, canResendNow, confirmationEmail, confirmationStatus, repickNoticeEmail } from '../emails'
import { SLOTS, placeholderSlotLabel, type Seeds, type Slot, type TeamSnap } from '../bracket'
import { buildSheet, type SheetGame } from '../entry-rules'
import { pool25, rowsPlaceholders } from './helpers'

const base = { poolName: 'Bowl Buster 2026', entryName: 'Hail Mary Hank', url: 'https://x.test/bowls/b/e/abc', lockAt: '2026-12-12T17:00:00.000Z',
  tiebreaker: 52, champion: 'Indiana', picks: [{ game: 'Pop-Tarts Bowl', team: 'BYU' }, { game: 'National Championship', team: 'Indiana' }] }

describe('confirmationEmail', () => {
  it('subject and contents', () => {
    const { subject, html } = confirmationEmail(base)
    expect(subject).toBe('Your Bowl Buster entry: Hail Mary Hank')
    for (const s of ['https://x.test/bowls/b/e/abc', 'Pop-Tarts Bowl', 'BYU', 'Indiana', '52', 'Dec 12', '11:00 AM']) expect(html).toContain(s)
  })
  it('says the same link becomes the way to the leaderboard once picks lock', () => {
    const { html } = confirmationEmail(base)
    expect(html).toContain('Once picks lock, the same button shows where you stand and takes you to the leaderboard')
    // Still one link in the email: the private one, on the button.
    expect(html.split(base.url)).toHaveLength(2)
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
// Every playoff slot here has its ESPN game (so a kickoff): the label is the game's own name.
const espnGame = (slot: Slot): SheetGame => ({ ...game(`g-${slot}`, `Game ${slot}`, slot), kickoff_at: '2026-12-20T01:00:00.000Z' })
const sheet = {
  poolName: 'P', lockAt: '2026-12-12T17:00:00.000Z', seeds,
  bowls: [game('b1', 'Alpha Bowl', null, team('x1', 'Ohio'), team('x2', 'Iowa')), game('b2', 'Beta Bowl', null, team('x3', 'Utah'), team('x4', 'Duke'))],
  playoff: SLOTS.map(espnGame),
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
  it('before ESPN fills a playoff slot, names it by its place in the bracket: eleven distinct labels', () => {
    const placeholders = buildSheet(pool25, 'P', rowsPlaceholders, 0)
    const picks = placeholders.playoff.map((g, i) => ({ gameId: g.id, teamId: placeholders.seeds[i + 1].id }))
    const out = buildConfirmationInput({ sheet: { ...placeholders, bowls: [] }, entryName: 'E', tiebreaker: 40, picks })
    const labels = out.picks.map(p => p.game)
    expect(labels).toEqual([
      'First Round · 8 vs 9', 'First Round · 7 vs 10', 'First Round · 6 vs 11', 'First Round · 5 vs 12',
      "Quarterfinal · 1 seed's game", "Quarterfinal · 2 seed's game", "Quarterfinal · 3 seed's game", "Quarterfinal · 4 seed's game",
      "Semifinal · 1 and 4 seeds' side", "Semifinal · 2 and 3 seeds' side",
      'National Championship',
    ])
    expect(new Set(labels).size).toBe(11)
    // The emailed labels for these slots are the very ones the pick lists show.
    for (const slot of ['QFA', 'QFB', 'QFC', 'QFD', 'SFA', 'SFB'] as const) expect(labels).toContain(placeholderSlotLabel(slot))
  })

  it('never prints an id: an unresolvable playoff pick is "Unknown team"', () => {
    const picks = fullPicks.map(p => (p.gameId === 'b1' || p.gameId === 'g-F' ? { ...p, teamId: 'zzz-raw-id' } : p))
    const out = buildConfirmationInput({ sheet, entryName: 'E', tiebreaker: 1, picks })
    expect(out.picks[0].team).toBe('No pick yet') // a bowl: the pick is not one of its two teams
    expect(out.champion).toBe('Unknown team')
    expect(JSON.stringify(out)).not.toContain('zzz-raw-id')
  })

  it('a bowl the entry owes a pick on (none, or one on a team that left) reads "No pick yet", never "Unknown team"', () => {
    // b1 was added late (no pick row); b2's pick is on Ohio, which is not one of b2's teams any more.
    const picks = fullPicks.filter(p => p.gameId !== 'b1').map(p => (p.gameId === 'b2' ? { ...p, teamId: 'x1' } : p))
    const out = buildConfirmationInput({ sheet, entryName: 'E', tiebreaker: 40, picks })
    expect(out.picks.slice(0, 2)).toEqual([{ game: 'Alpha Bowl', team: 'No pick yet' }, { game: 'Beta Bowl', team: 'No pick yet' }])
    expect(JSON.stringify(out)).not.toContain('Unknown team')
    expect(out.champion).toBe('Seed 11')
  })
})

describe('repickNoticeEmail', () => {
  const input = {
    poolName: 'Bowl Buster Test', name: 'Pat', lockAt: '2026-12-12T17:00:00.000Z',
    entries: [{ entryName: '<b>x</b>', games: ['Pop-Tarts Bowl: Iowa State vs Miami & Co'] }, { entryName: 'Second', games: ['A: B vs C', 'D: E vs F'] }],
  }
  const url = 'https://x.test/bowls/b/e/abc123'
  it('has the subject and the contents, escaped, with the link once', () => {
    const { subject, html } = repickNoticeEmail(input, url)
    expect(subject).toBe('Pick needed: Bowl Buster Test')
    expect(html).not.toContain('<b>x</b>')
    for (const s of ['&lt;b&gt;x&lt;/b&gt;', 'Pop-Tarts Bowl: Iowa State vs Miami &amp; Co', 'Second', 'D: E vs F', 'Sat, Dec 12 at 11:00 AM Central', 'Make my picks']) expect(html).toContain(s)
    expect(html.split(url)).toHaveLength(2)
  })
})
