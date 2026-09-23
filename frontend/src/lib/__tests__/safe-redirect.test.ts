import { describe, it, expect } from 'vitest'
import { safeNextPath } from '../safe-redirect'

describe('safeNextPath', () => {
  it('keeps same-site paths, including query and hash', () => {
    expect(safeNextPath('/join/abc123')).toBe('/join/abc123')
    expect(safeNextPath('/pools/1?tab=picks#top')).toBe('/pools/1?tab=picks#top')
    expect(safeNextPath('/reset-password')).toBe('/reset-password')
  })

  it('falls back when missing', () => {
    expect(safeNextPath(null)).toBe('/dashboard')
    expect(safeNextPath(undefined)).toBe('/dashboard')
    expect(safeNextPath('')).toBe('/dashboard')
    expect(safeNextPath(null, '/login')).toBe('/login')
  })

  it.each([
    'https://evil.com',
    'javascript:alert(1)',
    '@evil.com',
    'evil.com',
    '//evil.com',
    '/\\evil.com',
    '\\\\evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
  ])('rejects off-site value %j', (next) => {
    expect(safeNextPath(next)).toBe('/dashboard')
  })
})
