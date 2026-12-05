/**
 * Sends the Bowl Buster confirmation. Server-only. The entrant's email and private token are
 * read here and nowhere else: callers pass the entrant id, never the token.
 */
import { Resend } from 'resend'
import { FROM } from '@/lib/desperation/emails'
import { bowlEntryUrl, confirmationEmail, type ConfirmationEmailInput } from './emails'
import { errorMessage, type Admin } from './server'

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
    const { error: sendErr } = await new Resend(key).emails.send({ from: FROM, to: entrant.email, subject, html })
    if (sendErr) return await fail(errorMessage(sendErr))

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
