import { describe, expect, it } from 'vitest'
import nextConfig from '../../../next.config'

describe('security headers', () => {
  it('go on every path', async () => {
    const rules = await nextConfig.headers!()
    expect(rules).toHaveLength(1)
    expect(rules[0].source).toBe('/(.*)')
    const headers = Object.fromEntries(rules[0].headers.map((h) => [h.key, h.value]))
    expect(headers['X-Frame-Options']).toBe('DENY')
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'")
    expect(headers['X-Content-Type-Options']).toBe('nosniff')
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
  })
})
