/**
 * "Email me my links": one email with the private link of every Bowl Buster and Desperation pool
 * an address plays in. Server only; the caller has authorized nobody, so the links go to that
 * address and are never returned, and the outcome is for the server alone (the route answers the
 * same whatever it is).
 *
 * The stamp each pool already keeps for "their link was emailed" is the cooldown: it is claimed
 * before the send, so two requests at once send one email, and put back if the send fails.
 */
import { Resend } from 'resend'
import { createAdminClient } from '@/lib/supabase/admin'
import { bowlEntryUrl } from '@/lib/bowl/emails'
import { EMAIL_SEND_TIMEOUT_MS } from '@/lib/bowl/send'
import { entryUrl } from '@/lib/desperation/emails'
import { emailFrom } from '@/lib/site'
import { myLinksEmail, type MyLink } from './my-links-email'

type Admin = ReturnType<typeof createAdminClient>

/** Nobody is emailed again within this long of the last email that carried one of their links. */
export const LINKS_COOLDOWN_MS = 2 * 60_000

/** What the commissioner's Entries card shows for a send that failed. Never the provider's own words: they can repeat the address or a link. */
const NOT_SENT = 'They asked for their link again and the email did not go out.'

export type LinksOutcome = 'sent' | 'none' | 'recent' | 'failed'

/** Never throws. Logs a fixed phrase and the provider's error code, never an address or a link. */
export async function sendMyLinks(admin: Admin, rawEmail: string, now: Date = new Date()): Promise<LinksOutcome> {
  const email = rawEmail.trim().toLowerCase()
  try {
    const [bowlRead, ndRead] = await Promise.all([
      admin
        .from('bowl_entrants')
        .select('id, access_token, confirmation_sent_at, bowl_pools(public_slug, pools(name, archived_at))')
        .eq('email', email)
        .eq('active', true),
      admin
        .from('nd_entries')
        .select('id, access_token, invite_sent_at, nd_pools(public_slug, pools(name, archived_at))')
        .eq('email', email)
        .eq('active', true),
    ])
    // Half the links would read as all of them, so one list that cannot be read sends nothing
    if (bowlRead.error || ndRead.error) {
      console.error('[my-links] not sent: could not read', bowlRead.error ? 'bowl_entrants' : 'nd_entries')
      return 'failed'
    }

    const bowl = (bowlRead.data ?? []).filter((r) => r.bowl_pools?.public_slug && r.bowl_pools.pools && !r.bowl_pools.pools.archived_at)
    const nd = (ndRead.data ?? []).filter((r) => r.nd_pools?.public_slug && r.nd_pools.pools && !r.nd_pools.pools.archived_at)
    const links: MyLink[] = [
      ...bowl.map((r): MyLink => ({ kind: 'Bowl Buster', pool: r.bowl_pools!.pools!.name, url: bowlEntryUrl(r.bowl_pools!.public_slug!, r.access_token) })),
      ...nd.map((r): MyLink => ({ kind: 'NFL Desperation', pool: r.nd_pools!.pools!.name, url: entryUrl(r.nd_pools!.public_slug!, r.access_token) })),
    ]
    if (links.length === 0) return 'none'

    const stamp = now.toISOString()
    const cutoff = new Date(now.getTime() - LINKS_COOLDOWN_MS).toISOString()
    const nothingToClaim = { data: [] as Array<{ id: string }>, error: null }
    const [bowlClaim, ndClaim] = await Promise.all([
      bowl.length === 0 ? nothingToClaim
        : admin.from('bowl_entrants').update({ confirmation_sent_at: stamp }).in('id', bowl.map((r) => r.id))
            .or(`confirmation_sent_at.is.null,confirmation_sent_at.lt.${cutoff}`).select('id'),
      nd.length === 0 ? nothingToClaim
        : admin.from('nd_entries').update({ invite_sent_at: stamp }).in('id', nd.map((r) => r.id))
            .or(`invite_sent_at.is.null,invite_sent_at.lt.${cutoff}`).select('id'),
    ])
    const bowlIds = new Set((bowlClaim.data ?? []).map((r) => r.id))
    const ndIds = new Set((ndClaim.data ?? []).map((r) => r.id))

    const putBack = async () => {
      await Promise.all([
        ...bowl.filter((r) => bowlIds.has(r.id)).map((r) =>
          admin.from('bowl_entrants').update({ confirmation_sent_at: r.confirmation_sent_at, confirmation_error: NOT_SENT }).eq('id', r.id)),
        ...nd.filter((r) => ndIds.has(r.id)).map((r) =>
          admin.from('nd_entries').update({ invite_sent_at: r.invite_sent_at }).eq('id', r.id)),
      ])
    }

    if (bowlClaim.error || ndClaim.error) {
      console.error('[my-links] not sent: could not mark the send')
      await putBack()
      return 'failed'
    }
    if (bowlIds.size + ndIds.size === 0) return 'recent'

    const problem = await deliver(email, links)
    if (problem) {
      console.error('[my-links] not sent:', problem)
      await putBack()
      return 'failed'
    }
    if (bowlIds.size > 0) await admin.from('bowl_entrants').update({ confirmation_error: null }).in('id', [...bowlIds])
    return 'sent'
  } catch {
    console.error('[my-links] not sent: unexpected error')
    return 'failed'
  }
}

/** Null when it went out; otherwise a short reason that is safe to log. */
async function deliver(to: string, links: MyLink[]): Promise<string | null> {
  const key = process.env.RESEND_API_KEY
  if (!key) return 'email is not configured'
  const { subject, html } = myLinksEmail(links)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timedOut = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), EMAIL_SEND_TIMEOUT_MS) })
    const sending = new Resend(key).emails.send({ from: emailFrom(), to, subject, html })
    sending.catch(() => {})
    const outcome = await Promise.race([sending, timedOut])
    if (outcome === 'timeout') return 'the provider did not answer'
    return outcome.error ? `refused (${outcome.error.name})` : null
  } catch {
    return 'the provider could not be reached'
  } finally {
    clearTimeout(timer)
  }
}
