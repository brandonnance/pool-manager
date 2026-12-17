import { describe, expect, it } from 'vitest'
import { findPeople, type PersonRow } from '../find-people'

const row = (over: Partial<Omit<PersonRow, 'place'>> & { place?: Partial<PersonRow['place']> } = {}): PersonRow => ({
  name: 'Sam Smith', email: 'sam@example.com', also: [], ...over,
  place: { key: 'b', title: 'Bowl Buster', detail: '1 entry', href: '/pools/b', archived: false, openedAt: null, emailedAt: null, problem: null, ...over.place },
})
const names = (q: string, rows: PersonRow[]) => findPeople(rows, q).people.map((p) => p.name)

describe('findPeople', () => {
  it('needs two letters', () => {
    expect(findPeople([row()], ' s ')).toEqual({ people: [], more: 0 })
    expect(names('sa', [row()])).toEqual(['Sam Smith'])
  })
  it('finds by name, email or entry name, ignoring case, and every word has to match', () => {
    const rows = [row({ also: ['Thunder Cats'] }), row({ name: 'Pat Jones', email: 'pat@example.com' })]
    expect(names('SMITH', rows)).toEqual(['Sam Smith'])
    expect(names('pat@ex', rows)).toEqual(['Pat Jones'])
    expect(names('thunder', rows)).toEqual(['Sam Smith'])
    expect(names('smith sam', rows)).toEqual(['Sam Smith'])
    expect(names('sam jones', rows)).toEqual([])
  })
  it('joins one person\'s pools by email, whichever pool the words matched in', () => {
    const { people } = findPeople([
      row(),
      row({ name: 'Sammy', email: 'SAM@example.com', place: { key: 'n', title: 'Desperation', detail: 'Player' } }),
    ], 'smith')
    expect(people).toHaveLength(1)
    expect(people[0]).toMatchObject({ name: 'Sam Smith', otherNames: ['Sammy'], email: 'sam@example.com', nameOnly: false })
    expect(people[0].places.map((p) => p.title)).toEqual(['Bowl Buster', 'Desperation'])
  })
  it('never joins a name without an email to a person with one, but joins the same typed name across grids', () => {
    const { people } = findPeople([
      row(),
      row({ email: null, place: { key: 's1', title: 'CFP Squares', detail: '2 squares' } }),
      row({ name: 'sam smith', email: null, place: { key: 's2', title: 'SB Squares', archived: true } }),
    ], 'sam')
    expect(people.map((p) => [p.name, p.nameOnly, p.places.map((x) => x.title)])).toEqual([
      ['Sam Smith', false, ['Bowl Buster']],
      ['Sam Smith', true, ['CFP Squares', 'SB Squares']],
    ])
  })
  it('a person with no name goes by the start of their email', () => {
    expect(names('pat', [row({ name: null, email: 'pat@example.com' })])).toEqual(['pat'])
  })
  it('current pools come before archived ones', () => {
    const { people } = findPeople([row({ place: { key: 'old', title: 'Old', archived: true } }), row({ place: { key: 'new', title: 'New' } })], 'sam')
    expect(people[0].places.map((p) => p.title)).toEqual(['New', 'Old'])
  })
  it('a name that starts with what was typed comes first, then by name; twenty at most, and says how many more', () => {
    expect(names('an', [row({ name: 'Dan', email: 'd@x.co' }), row({ name: 'Zed Andrews', email: 'z@x.co' }), row({ name: 'Ann', email: 'a@x.co' })]))
      .toEqual(['Ann', 'Zed Andrews', 'Dan'])
    const many = Array.from({ length: 23 }, (_, i) => row({ name: `Sam ${String(i).padStart(2, '0')}`, email: `s${i}@x.co` }))
    const found = findPeople(many, 'sam')
    expect(found.people).toHaveLength(20)
    expect(found.more).toBe(3)
  })
})
