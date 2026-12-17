/** The "here are your links" email: one button for each pool a person plays in. Pure: no I/O. */
import { button, esc, shell } from '@/lib/bowl/emails'
import { siteHost } from '@/lib/site'

export interface MyLink {
  kind: 'Bowl Buster' | 'NFL Desperation'
  pool: string
  /** The person's private link: it goes into this email and nowhere else. */
  url: string
}

export function myLinksEmail(links: MyLink[]): { subject: string; html: string } {
  const one = links.length === 1
  const pools = links
    .map((l) => `
      <div style="border-top: 1px solid #cdd6c8; padding: 20px 0;">
        <p style="margin: 0; font-size: 17px; font-weight: 600;">${esc(l.pool)}</p>
        <p style="color: #56605a; margin: 2px 0 14px 0; font-size: 14px;">${l.kind}</p>
        ${button(l.url, 'Open my picks')}
      </div>`)
    .join('')
  return {
    subject: one ? `Your ${links[0].pool} link` : 'Your pool links',
    html: shell(`
      <h1 style="margin: 0 0 8px 0; font-size: 24px;">${one ? 'Here’s your link' : 'Here are your links'}</h1>
      <p style="font-size: 15px; line-height: 1.5; margin: 0 0 20px 0;">
        ${one ? 'The button opens' : 'Each button opens'} your own picks. You don’t need an account or a password.
      </p>
      ${pools}
      <p style="color: #56605a; font-size: 13px; line-height: 1.5; margin: 0; border-top: 1px solid #cdd6c8; padding-top: 20px;">
        Keep this email, and keep ${one ? 'the link' : 'the links'} private: anyone who has ${one ? 'it' : 'one'} can open your picks.
        Didn’t ask for this? Someone typed your email on ${esc(siteHost())}. Nothing has changed, and you can ignore it.
      </p>
    `),
  }
}
