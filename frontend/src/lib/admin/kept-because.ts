/**
 * Why an account cannot be deleted, in words. The rule itself is the database's `account_holds()`
 * (docs/migrations/2026-12-17-delete-account.sql), which `delete_account()` also refuses on; a
 * reason added there needs its words here.
 */
import { pickListNames } from '@/lib/history/names'

/** One row of `account_holds()`. */
export interface AccountHold { user_id: string; kind: string; name: string | null }

/** A sentence for each kind of reason, or null when nothing is attached and the account can be deleted. */
export function keptBecause(holds: AccountHold[]): string | null {
  if (holds.length === 0) return null
  const named = (kind: string) => holds.filter((h) => h.kind === kind).map((h) => h.name)
  const runs = named('runs')
  const sentence = (text: string, names: Array<string | null>) => (names.length > 0 ? `${text} ${pickListNames(names)}.` : null)
  const reasons = [
    sentence('Runs', runs),
    sentence('Has an entry in', named('entry')),
    sentence('Helped set up', named('ran').filter((name) => !runs.includes(name))),
    named('settings').length > 0 ? 'Changed the site settings.' : null,
  ].filter(Boolean)
  return reasons.length > 0 ? reasons.join(' ') : 'Something is attached to this account.'
}
