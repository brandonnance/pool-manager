/**
 * "Find anyone" on the super admin's home page: which people match what was typed, and every pool each
 * one is in. Pure; `lib/data/find-people.ts` reads the rows.
 *
 * An email is what makes two rows the same person. A name on a squares grid has none, so it is only
 * ever joined to the same name on another grid, and says it was matched by name alone.
 */

/** One way a person is on the site: an entry in a pool, a role, an account. */
export interface Place {
  key: string
  title: string
  detail: string
  href: string
  archived: boolean
  /** Their private link: last opened, last emailed, and what is wrong with it */
  openedAt: string | null
  emailedAt: string | null
  problem: string | null
}

export interface PersonRow {
  name: string | null
  email: string | null
  /** Other words they can be found by: the names of their entries */
  also: string[]
  place: Place
}

export interface FoundPerson {
  key: string
  name: string
  /** What else they are called elsewhere */
  otherNames: string[]
  email: string | null
  nameOnly: boolean
  places: Place[]
}

export interface Found {
  people: FoundPerson[]
  /** How many more matched than are shown */
  more: number
}

export const MIN_LETTERS = 2
const SHOWN = 20

const lower = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

/** The start of any word in the name. */
const startsWord = (name: string, typed: string) => lower(name).split(/\s+/).some((w) => w.startsWith(typed))

export function findPeople(rows: PersonRow[], typed: string): Found {
  const asked = lower(typed)
  if (asked.length < MIN_LETTERS) return { people: [], more: 0 }
  const words = asked.split(/\s+/)

  const groups = new Map<string, PersonRow[]>()
  for (const r of rows) {
    const key = lower(r.email) || (lower(r.name) && `name:${lower(r.name)}`)
    if (!key) continue
    groups.set(key, [...(groups.get(key) ?? []), r])
  }

  const found: FoundPerson[] = []
  for (const [key, own] of groups) {
    const text = own.flatMap((r) => [r.name, r.email, ...r.also]).map(lower).join('\n')
    if (!words.every((w) => text.includes(w))) continue
    const email = lower(own[0].email) || null
    const names = new Map<string, string>()
    for (const r of own) if (lower(r.name) && !names.has(lower(r.name))) names.set(lower(r.name), r.name!.trim())
    const [name = email!.split('@')[0], ...otherNames] = names.values()
    found.push({
      key, name, otherNames, email, nameOnly: !email,
      places: [...own.filter((r) => !r.place.archived), ...own.filter((r) => r.place.archived)].map((r) => r.place),
    })
  }

  const first = (p: FoundPerson) => (startsWord(p.name, words[0]) ? 0 : 1)
  found.sort((a, b) => first(a) - first(b) || a.name.localeCompare(b.name) || Number(a.nameOnly) - Number(b.nameOnly))
  return { people: found.slice(0, SHOWN), more: Math.max(0, found.length - SHOWN) }
}
