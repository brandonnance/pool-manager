/**
 * The site's own public address and the email identity that goes with it.
 *
 * One setting drives all of it: NEXT_PUBLIC_APP_URL (a Vercel env var, inlined at
 * build, so a change needs a redeploy). It sets absolute links in emails, the base
 * for link-preview image URLs, the email sender and the email footer. Browser code
 * that builds share links uses window.location.origin and follows the address the
 * visitor is on.
 *
 * The sender's domain must be a verified sending domain in Resend before the setting
 * points at it, or every email fails (entries still save; the send is recorded as failed).
 *
 * Pure: no I/O. Each function takes the raw setting for tests and defaults to the env var.
 */

/** The product name as text: browser tabs, link previews, page footers (as `BRAND_NAME`) and the email sender. The logo draws its own letters (components/brand/logo-art.ts). */
export const SITE_NAME = 'Drewsbracket'

/** Used when the setting is unset or unreadable, and for mail from hosts that cannot send. */
const FALLBACK_ORIGIN = 'https://pools.brandon-nance.com'
const FALLBACK_HOST = 'pools.brandon-nance.com'

/**
 * Verified sending domains that are still too new to send from. drewsbracket.com was
 * registered on 2026-12-13 and the first email from it (2026-12-15) went to junk in iCloud,
 * so mail keeps the long-used sender until the domain has some age. Links and the footer
 * already use the new address. Empty this list to send from the site's own address.
 */
const TOO_NEW_TO_SEND = ['drewsbracket.com']

/** The site's origin with no trailing slash, e.g. `https://drewsbracket.com`. */
export function siteOrigin(raw: string | undefined = process.env.NEXT_PUBLIC_APP_URL): string {
  if (!raw) return FALLBACK_ORIGIN
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return FALLBACK_ORIGIN
    return url.origin
  } catch {
    return FALLBACK_ORIGIN
  }
}

/** The address people see, without `www.`, e.g. `drewsbracket.com`. */
export function siteHost(raw: string | undefined = process.env.NEXT_PUBLIC_APP_URL): string {
  return new URL(siteOrigin(raw)).host.replace(/^www\./, '')
}

/**
 * A local, preview or bare-IP address is never a verified sending domain, so mail from
 * such a deployment keeps the fallback sender. So does a domain in TOO_NEW_TO_SEND.
 */
function canSendFrom(host: string): boolean {
  if (host.includes(':')) return false // a port, or an IPv6 address
  if (host === 'localhost' || host.endsWith('.localhost')) return false
  if (host.endsWith('.vercel.app')) return false
  if (/^\d+(\.\d+){3}$/.test(host)) return false
  if (TOO_NEW_TO_SEND.includes(host)) return false
  return host.includes('.')
}

/** The sender on every email, e.g. `Drewsbracket <noreply@pools.brandon-nance.com>`. */
export function emailFrom(raw: string | undefined = process.env.NEXT_PUBLIC_APP_URL): string {
  const host = siteHost(raw)
  return `${SITE_NAME} <noreply@${canSendFrom(host) ? host : FALLBACK_HOST}>`
}

/** The line printed under every email: the site address alone, e.g. `drewsbracket.com`. */
export function emailFooter(raw: string | undefined = process.env.NEXT_PUBLIC_APP_URL): string {
  return siteHost(raw)
}
