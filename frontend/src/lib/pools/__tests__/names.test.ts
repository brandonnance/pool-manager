import { describe, expect, it } from 'vitest'
import { cleanName, NAME_MAX, nameProblem } from '../names'

describe('the name of a pool or an organization', () => {
  it('is trimmed, on one line, without invisible characters', () => {
    expect(cleanName('  Bowl \n Buster​  2026 ')).toBe('Bowl Buster 2026')
  })
  it('has to say something, and fit', () => {
    expect(nameProblem(' ​ ')).toBe('Type a name.')
    expect(nameProblem('x'.repeat(NAME_MAX))).toBeNull()
    expect(nameProblem('x'.repeat(NAME_MAX + 1))).toBe('Use 80 characters or fewer.')
  })
})
