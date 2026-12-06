/** Pure rules for the commissioner fixing a person's name or email. */
import { normalizeEmail, normalizeEntryName } from './entry-rules'

export const EMAIL_IN_USE_ERROR = 'Someone else in this pool already uses that email.'

export type EntrantUpdatePlan =
  | { ok: false; status: number; error: string }
  | { ok: true; patch: { name?: string; email?: string }; emailChanged: boolean } // patch {} = nothing to do

/**
 * What an update to a person would change. A value that is present must be valid; one that equals
 * the current value after normalizing is left out of the patch.
 */
export function planEntrantUpdate(
  current: { name: string; email: string },
  input: { name?: unknown; email?: unknown },
): EntrantUpdatePlan {
  const patch: { name?: string; email?: string } = {}

  if (input.name !== undefined) {
    const raw = input.name
    const name = typeof raw === 'string' && raw.length <= 200 ? normalizeEntryName(raw) : ''
    if (name.length < 1 || name.length > 60) return { ok: false, status: 400, error: 'Enter a name.' }
    if (name !== current.name) patch.name = name
  }

  if (input.email !== undefined) {
    const email = normalizeEmail(input.email)
    if (email === null) return { ok: false, status: 400, error: "That doesn't look like an email address." }
    if (email !== current.email.trim().toLowerCase()) patch.email = email
  }

  return { ok: true, patch, emailChanged: patch.email !== undefined }
}
