import { describe, expect, it } from 'vitest'
import { emailFooter, emailFrom, siteHost, siteOrigin } from '../site'

describe('siteOrigin', () => {
  it('uses the configured address, without a trailing slash or path', () => {
    expect(siteOrigin('https://drewsbracket.com')).toBe('https://drewsbracket.com')
    expect(siteOrigin('https://drewsbracket.com/')).toBe('https://drewsbracket.com')
    expect(siteOrigin('https://drewsbracket.com/some/path')).toBe('https://drewsbracket.com')
  })

  it('falls back to the current address when unset, blank or unreadable', () => {
    expect(siteOrigin('')).toBe('https://pools.brandon-nance.com')
    expect(siteOrigin('   ')).toBe('https://pools.brandon-nance.com')
    expect(siteOrigin('not a url')).toBe('https://pools.brandon-nance.com')
    expect(siteOrigin('javascript:alert(1)')).toBe('https://pools.brandon-nance.com')
  })

  it('keeps a local address for development', () => {
    expect(siteOrigin('http://localhost:3000')).toBe('http://localhost:3000')
  })
})

describe('siteHost', () => {
  it('is the address people see, without www', () => {
    expect(siteHost('https://drewsbracket.com')).toBe('drewsbracket.com')
    expect(siteHost('https://www.drewsbracket.com')).toBe('drewsbracket.com')
    expect(siteHost('https://pools.brandon-nance.com')).toBe('pools.brandon-nance.com')
  })
})

describe('emailFrom', () => {
  it('sends from the site address', () => {
    expect(emailFrom('https://pools.brandon-nance.com')).toBe('Drewsbracket <noreply@pools.brandon-nance.com>')
    expect(emailFrom('https://www.example.com')).toBe('Drewsbracket <noreply@example.com>')
  })

  it('keeps the long-used sender while drewsbracket.com is too new to send from', () => {
    expect(emailFrom('https://drewsbracket.com')).toBe('Drewsbracket <noreply@pools.brandon-nance.com>')
    expect(emailFrom('https://www.drewsbracket.com')).toBe('Drewsbracket <noreply@pools.brandon-nance.com>')
  })

  it('keeps the current sender when the site address cannot send mail', () => {
    // Local, preview and bare-IP addresses are never verified sending domains.
    for (const raw of ['http://localhost:3000', 'https://pool-manager-abc123.vercel.app', 'http://127.0.0.1:3000', '']) {
      expect(emailFrom(raw)).toBe('Drewsbracket <noreply@pools.brandon-nance.com>')
    }
  })
})

describe('emailFooter', () => {
  it('is the site address alone, with no site name', () => {
    expect(emailFooter('https://drewsbracket.com')).toBe('drewsbracket.com')
    expect(emailFooter('')).toBe('pools.brandon-nance.com')
  })
})
