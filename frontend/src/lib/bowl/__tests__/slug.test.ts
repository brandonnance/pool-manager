import { describe, it, expect } from 'vitest'
import { normalizeSubmitSlug } from '../submit-slug'

describe('normalizeSubmitSlug', () => {
  it('trims and lowercases', () => expect(normalizeSubmitSlug(' MyPool ')).toBe('mypool'))
  it('rejects bad slugs', () => {
    expect(normalizeSubmitSlug('ab')).toBeNull()
    expect(normalizeSubmitSlug('a'.repeat(51))).toBeNull()
    expect(normalizeSubmitSlug('bad slug!')).toBeNull()
    expect(normalizeSubmitSlug(5)).toBeNull()
    expect(normalizeSubmitSlug(undefined)).toBeNull()
  })
})
