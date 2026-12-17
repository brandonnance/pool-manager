import { normalizeEntryName } from '@/lib/bowl/entry-rules'

/** The name of a pool or an organization, as people type it into the rename box. Pure, client-safe. */
export const NAME_MAX = 80

/** On one line, trimmed, without control or invisible characters. */
export const cleanName = normalizeEntryName

/** Why this cannot be a name, or null when it can. */
export function nameProblem(raw: string): string | null {
  const name = cleanName(raw)
  if (!name) return 'Type a name.'
  return name.length > NAME_MAX ? `Use ${NAME_MAX} characters or fewer.` : null
}
