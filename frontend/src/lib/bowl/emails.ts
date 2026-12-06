/**
 * Bowl Buster confirmation email. Pure: no I/O. The private link is only ever delivered here.
 * `shell`, `esc` and `button` are copies of the private helpers in lib/desperation/emails.ts so
 * the two emails look alike without touching that file.
 */
import { appUrl } from '@/lib/desperation/emails'
import { POOL_TIMEZONE } from '@/lib/desperation/schedule'
import { SLOTS, firstRoundLabel, placeholderSlotLabel, type Seeds } from './bracket'
import { missingPicks, type Sheet, type SheetGame } from './entry-rules'
import { fmtLockLabel } from './format'

export function bowlEntryUrl(slug: string, token: string): string {
  return `${appUrl()}/bowls/${slug}/e/${token}`
}

export interface ConfirmationEmailInput {
  poolName: string
  entryName: string
  url: string
  lockAt: string
  tiebreaker: number
  picks: Array<{ game: string; team: string }> // sheet order: bowls, then the bracket by round
  champion: string
}

/** Escape text for safe interpolation into email HTML (body text and attribute values). */
function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function fmt(date: string | Date): string {
  return new Date(date).toLocaleString('en-US', {
    timeZone: POOL_TIMEZONE,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
}

function shell(inner: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #edf0ea; color: #1a1f1c;">
  <div style="background-color: #ffffff; border: 1px solid #cdd6c8; border-top: 6px solid #1f5c3d; border-radius: 0 0 4px 4px; padding: 32px;">
    ${inner}
  </div>
  <p style="color: #56605a; font-size: 12px; text-align: center; margin-top: 24px;">BN Pools - pools.brandon-nance.com</p>
</body></html>`
}

function button(href: string, label: string): string {
  return `<a href="${esc(href)}" style="display: inline-block; background-color: #1f5c3d; color: #ffffff; text-decoration: none; padding: 14px 28px; border-radius: 4px; font-weight: 600; font-size: 16px;">${label}</a>`
}

export function confirmationEmail(input: ConfirmationEmailInput): { subject: string; html: string } {
  const rows = input.picks
    .map(p => `<tr><td style="padding: 6px 12px 6px 0; border-bottom: 1px solid #cdd6c8; font-size: 14px;">${esc(p.game)}</td><td style="padding: 6px 0; border-bottom: 1px solid #cdd6c8; font-size: 14px; font-weight: 600;">${esc(p.team)}</td></tr>`)
    .join('')
  return {
    subject: `Your Bowl Buster entry: ${input.entryName}`,
    html: shell(`
      <h1 style="margin: 0 0 4px 0; font-size: 24px;">${esc(input.entryName)}</h1>
      <p style="color: #56605a; margin: 0 0 24px 0; font-size: 14px;">${esc(input.poolName)}</p>
      <p style="font-size: 15px; line-height: 1.5; margin: 0 0 20px 0;">
        Your entry is in. Picks lock ${esc(fmt(input.lockAt))}.
      </p>
      <p style="font-size: 15px; line-height: 1.5; margin: 0 0 20px 0;">
        Keep this email. Once picks lock, the same button shows where you stand and takes you to the leaderboard: every entry and every pick, scored live.
      </p>
      ${button(input.url, 'See your entries')}
      <p style="font-size: 15px; line-height: 1.5; margin: 24px 0 8px 0;">
        <strong>Champion:</strong> ${esc(input.champion)}<br>
        <strong>Tiebreaker:</strong> ${esc(String(input.tiebreaker))} total points
      </p>
      <table style="width: 100%; border-collapse: collapse; margin: 0 0 24px 0;">${rows}</table>
      <p style="color: #56605a; font-size: 13px; line-height: 1.5; margin: 0;">
        This link is private to you and shows every entry under this email. Don't share it.
      </p>
    `),
  }
}

/** Did the most recent attempt work? A stored error means it failed, even if an older send succeeded. */
export function confirmationStatus(e: { confirmation_sent_at: string | null; confirmation_error: string | null }): 'sent' | 'failed' | 'never' {
  if (e.confirmation_error !== null) return 'failed'
  return e.confirmation_sent_at ? 'sent' : 'never'
}

/** Resend is refused while the last confirmation is under this old. */
export const RESEND_COOLDOWN_MS = 60_000

/** May the confirmation go out again? Never sent (or unreadable) means yes. */
export function canResendNow(sentAt: string | null, now: Date): boolean {
  if (!sentAt) return true
  const sent = Date.parse(sentAt)
  if (Number.isNaN(sent)) return true
  return now.getTime() - sent >= RESEND_COOLDOWN_MS
}

const UNKNOWN_TEAM = 'Unknown team'
const NO_PICK_YET = 'No pick yet'

/**
 * The one place that turns a saved entry into email contents, used by both the submit path and
 * resend so the two emails cannot drift. Team names come from the pool's seeds first, then the
 * game rows; a raw id is never printed. A bowl the entry owes a pick on (`missingPicks`: no pick,
 * or one on a team no longer in the game, as after a late add or a swap) reads "No pick yet".
 */
export function buildConfirmationInput(args: {
  sheet: Pick<Sheet, 'poolName' | 'lockAt' | 'bowls' | 'playoff'> & { seeds: Seeds }
  entryName: string
  tiebreaker: number
  picks: Array<{ gameId: string; teamId: string }>
}): Omit<ConfirmationEmailInput, 'url'> {
  const { sheet } = args
  const names = new Map<string, string>()
  for (const t of Object.values(sheet.seeds)) if (t?.id && t.name) names.set(t.id, t.name)
  const games: SheetGame[] = [...sheet.bowls, ...SLOTS.map(slot => sheet.playoff.find(g => g.slot === slot)).filter((g): g is SheetGame => !!g)]
  for (const g of games) for (const t of [g.home, g.away]) if (t?.id && t.name && !names.has(t.id)) names.set(t.id, t.name)

  const teamByGame = new Map(args.picks.map(p => [p.gameId, p.teamId]))
  const owed = new Set(missingPicks(sheet, Object.fromEntries(teamByGame)).map(g => g.id))
  const nameFor = (g: SheetGame) => {
    if (owed.has(g.id)) return NO_PICK_YET
    const id = teamByGame.get(g.id)
    return (id && names.get(id)) || UNKNOWN_TEAM
  }
  // First Round games by their seeds; a slot ESPN hasn't filled yet (no kickoff) by its place in
  // the bracket, as the pick lists name it; anything else by its own name.
  const label = (g: SheetGame) =>
    (g.slot && (firstRoundLabel(g.slot) ?? (g.kickoff_at ? null : placeholderSlotLabel(g.slot)))) || g.name
  const picks = games.map(g => ({ game: label(g), team: nameFor(g) }))
  const final = sheet.playoff.find(g => g.slot === 'F')
  return {
    poolName: sheet.poolName,
    entryName: args.entryName,
    lockAt: sheet.lockAt,
    tiebreaker: args.tiebreaker,
    picks,
    champion: final ? nameFor(final) : UNKNOWN_TEAM,
  }
}

export interface RepickNoticeInput {
  poolName: string
  name: string
  lockAt: string
  entries: Array<{ entryName: string; games: string[] }>
}

/** The notice to a person whose entries have no pick on a game that changed. One email per person, one button. */
export function repickNoticeEmail(input: RepickNoticeInput, url: string): { subject: string; html: string } {
  const list = input.entries
    .map(e => `<p style="font-size: 15px; font-weight: 600; margin: 16px 0 4px 0;">${esc(e.entryName)}</p><ul style="margin: 0; padding-left: 20px; font-size: 14px; line-height: 1.6;">${e.games.map(g => `<li>${esc(g)}</li>`).join('')}</ul>`)
    .join('')
  return {
    subject: `Pick needed: ${input.poolName}`,
    html: shell(`
      <h1 style="margin: 0 0 4px 0; font-size: 24px;">Pick needed</h1>
      <p style="color: #56605a; margin: 0 0 24px 0; font-size: 14px;">${esc(input.poolName)}</p>
      <p style="font-size: 15px; line-height: 1.5; margin: 0 0 8px 0;">
        Hi ${esc(input.name)}, a game on your sheet changed and your entry has no pick for it yet:
      </p>
      ${list}
      <p style="font-size: 15px; line-height: 1.5; margin: 20px 0 20px 0;">
        Picks lock ${esc(fmtLockLabel(input.lockAt))}.
      </p>
      ${button(url, 'Make my picks')}
      <p style="color: #56605a; font-size: 13px; line-height: 1.5; margin: 24px 0 0 0;">
        This link is private to you. Don't share it.
      </p>
    `),
  }
}
