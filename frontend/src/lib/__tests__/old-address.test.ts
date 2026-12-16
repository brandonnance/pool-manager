// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.hoisted(async () => {
  // Next.js expects its server to have set this up
  const { AsyncLocalStorage } = await import('node:async_hooks')
  Object.assign(globalThis, { AsyncLocalStorage })
})
import { getRedirectUrl, unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'
import nextConfig from '../../../next.config'

const OLD = 'https://pools.brandon-nance.com'
const NEW = 'https://drewsbracket.com'
const visit = (url: string) => unstable_getResponseFromNextConfig({ url, nextConfig, headers: { host: new URL(url).host } })

describe('the old address', () => {
  it.each([
    ['/'],
    ['/login'],
    ['/desperation/some-pool/e/0123abcdef'],
    ['/bowls/some-pool/e/0123abcdef/edit/42'],
    ['/view/squares-pool?tab=winners&round=2'],
    ['/join/abc?next=%2Fdashboard'],
    ['/api-notes'],
  ])('sends %s to the same page on the new address for good', async (path) => {
    const res = await visit(OLD + path)
    expect(res.status).toBe(308)
    expect(getRedirectUrl(res)).toBe(NEW + path)
  })

  // A page opened before the redirect keeps calling the address it came from, and a browser
  // refuses to follow that call to another site: answering it here is what saves the pick.
  it.each([
    ['/api/desperation/pick'],
    ['/api/desperation/board?token=x&week=15'],
    ['/_next/static/chunks/main.js'],
  ])('still answers %s for pages that are already open', async (path) => {
    expect(getRedirectUrl(await visit(OLD + path))).toBeNull()
  })

  it.each([NEW, 'https://www.drewsbracket.com', 'http://localhost:3000', 'https://pool-manager-git-x.vercel.app'])('is the only one redirected: %s is left alone', async (origin) => {
    expect(getRedirectUrl(await visit(`${origin}/login`))).toBeNull()
  })
})
