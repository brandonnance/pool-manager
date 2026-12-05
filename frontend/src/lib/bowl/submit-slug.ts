/** Trimmed, lowercased slug, or null when it is not a valid pool slug (matches the database check). */
export function normalizeSubmitSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const slug = raw.trim().toLowerCase()
  return /^[a-z0-9-]{3,50}$/.test(slug) ? slug : null
}
