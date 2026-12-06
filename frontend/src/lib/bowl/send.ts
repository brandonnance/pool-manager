/**
 * Sends the Bowl Buster confirmation. Server-only. The entrant's email and private token are
 * read here and nowhere else: callers pass the entrant id, never the token.
 */
import { randomBytes } from 'node:crypto'
import { Resend } from 'resend'
import { FROM } from '@/lib/desperation/emails'
import { bowlEntryUrl, confirmationEmail, repickNoticeEmail, type ConfirmationEmailInput, type RepickNoticeInput } from './emails'
import { errorMessage, type Admin } from './server'

/** A new private-link token, in the format the database default makes (48 hex characters). */
export function newAccessToken(): string {
  return randomBytes(24).toString('hex')
}

/** Longest the confirmation waits for the email provider before it counts as a failed send. */
export const EMAIL_SEND_TIMEOUT_MS = 8_000

/**
 * Email the entrant their private link and picks, then stamp confirmation_sent_at (clearing
 * confirmation_error) or store confirmation_error. Never throws; never logs the token, link
 * or address.
 */
export async function sendConfirmation(
  admin: Admin,
  entrantId: string,
  input: Omit<ConfirmationEmailInput, 'url'>,
  slug: string,
): Promise<boolean> {
  const fail = async (message: string): Promise<false> => {
    console.error('[bowl/email]', entrantId, message)
    try {
      const { error } = await admin.from('bowl_entrants').update({ confirmation_error: message.slice(0, 300) }).eq('id', entrantId)
      if (error) console.error('[bowl/email]', entrantId, 'could not record error:', errorMessage(error))
    } catch (e) {
      console.error('[bowl/email]', entrantId, 'could not record error:', errorMessage(e))
    }
    return false
  }

  try {
    const { data: entrant, error: loadErr } = await admin
      .from('bowl_entrants').select('email, access_token').eq('id', entrantId).maybeSingle()
    if (loadErr) return await fail(`Could not load the entrant: ${errorMessage(loadErr)}`)
    if (!entrant) return await fail('Entrant not found')

    const key = process.env.RESEND_API_KEY
    if (!key) return await fail('Email is not configured (no API key)')

    const { subject, html } = confirmationEmail({ ...input, url: bowlEntryUrl(slug, entrant.access_token) })
    // Raced against a timer so a hung provider cannot hold up the submit. What the send does
    // after the timeout is ignored (the entrant may still get the email; nothing is recorded).
    const sending = new Resend(key).emails.send({ from: FROM, to: entrant.email, subject, html })
    sending.catch(() => {})
    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), EMAIL_SEND_TIMEOUT_MS) })
    const outcome = await Promise.race([sending, timedOut]).finally(() => clearTimeout(timer))
    if (outcome === 'timeout') return await fail(`The email provider did not answer in ${EMAIL_SEND_TIMEOUT_MS / 1000} seconds (timed out)`)
    if (outcome.error) return await fail(errorMessage(outcome.error))

    const { error: stampErr } = await admin
      .from('bowl_entrants')
      .update({ confirmation_sent_at: new Date().toISOString(), confirmation_error: null })
      .eq('id', entrantId)
    if (stampErr) console.error('[bowl/email]', entrantId, 'sent, but could not stamp:', errorMessage(stampErr))
    return true
  } catch (e) {
    return await fail(errorMessage(e))
  }
}

export type NoticeOutcome = 'sent' | 'failed' | 'quota'

/** Pause between notices, and the longest a run keeps sending (the route has 30 seconds in all). */
export const REPICK_SEND_GAP_MS = 250
export const REPICK_SEND_BUDGET_MS = 18_000

/**
 * Email one person that a game on their sheet needs a pick, then stamp repick_notice_sent_at
 * (clearing repick_notice_error) or store repick_notice_error. 'quota' means the email service's
 * daily limit is used up: the caller stops. Never throws; logs only the person's id and a fixed
 * phrase, never the address, the link or the provider's message (which can repeat them).
 */
export async function sendRepickNotice(
  admin: Admin,
  entrantId: string,
  input: RepickNoticeInput,
  slug: string,
): Promise<NoticeOutcome> {
  const record = async (message: string): Promise<void> => {
    try {
      const { error } = await admin.from('bowl_entrants').update({ repick_notice_error: message.slice(0, 300) }).eq('id', entrantId)
      if (error) console.error('[bowl/notice]', entrantId, 'could not record error')
    } catch {
      console.error('[bowl/notice]', entrantId, 'could not record error')
    }
  }
  const fail = async (message: string, outcome: NoticeOutcome = 'failed'): Promise<NoticeOutcome> => {
    console.error('[bowl/notice]', entrantId, outcome === 'quota' ? 'daily quota used up' : 'not sent')
    await record(message)
    return outcome
  }

  try {
    const { data: entrant, error: loadErr } = await admin
      .from('bowl_entrants').select('email, access_token').eq('id', entrantId).maybeSingle()
    if (loadErr) return await fail(`Could not load the entrant: ${errorMessage(loadErr)}`)
    if (!entrant) return await fail('Entrant not found')

    const key = process.env.RESEND_API_KEY
    if (!key) return await fail('Email is not configured (no API key)')

    const { subject, html } = repickNoticeEmail(input, bowlEntryUrl(slug, entrant.access_token))
    const sending = new Resend(key).emails.send({ from: FROM, to: entrant.email, subject, html })
    sending.catch(() => {})
    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), EMAIL_SEND_TIMEOUT_MS) })
    const outcome = await Promise.race([sending, timedOut]).finally(() => clearTimeout(timer))
    if (outcome === 'timeout') return await fail(`The email provider did not answer in ${EMAIL_SEND_TIMEOUT_MS / 1000} seconds (timed out)`)
    if (outcome.error) {
      const quota = (outcome.error as { name?: unknown }).name === 'daily_quota_exceeded'
      return await fail(errorMessage(outcome.error), quota ? 'quota' : 'failed')
    }

    const { error: stampErr } = await admin
      .from('bowl_entrants')
      .update({ repick_notice_sent_at: new Date().toISOString(), repick_notice_error: null })
      .eq('id', entrantId)
    if (stampErr) console.error('[bowl/notice]', entrantId, 'sent, but could not stamp')
    return 'sent'
  } catch {
    return await fail('The email could not be sent')
  }
}
