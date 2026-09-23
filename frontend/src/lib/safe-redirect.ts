/**
 * Sanitize a user-supplied "where to go after sign-in" value (`?next=`).
 *
 * Only same-site paths are allowed. Anything that would leave the site —
 * `https://evil.com`, `//evil.com`, `/\evil.com`, `@evil.com` (which turns
 * `${origin}${next}` into `https://ours@evil.com`) — falls back to `fallback`.
 */
export function safeNextPath(next: string | null | undefined, fallback = '/dashboard'): string {
  if (!next || !next.startsWith('/')) return fallback

  // Resolve against a dummy origin: the URL parser applies the same
  // backslash/tab/newline normalization browsers do, so if the result
  // lands on another origin, a browser would have left the site too.
  const base = 'http://same-site.invalid'
  try {
    const url = new URL(next, base)
    if (url.origin !== base) return fallback
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return fallback
  }
}
