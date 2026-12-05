import { describe, it, expect } from 'vitest'
import { createRateLimiter } from '../rate-limit'

describe('rate limiter', () => {
  const HOUR = 60 * 60 * 1000

  it('lets the 60th request through and refuses the 61st', () => {
    const l = createRateLimiter(60, HOUR)
    for (let i = 1; i <= 60; i++) expect(l.limited('ip:slug', 1000)).toBe(false)
    expect(l.limited('ip:slug', 1000)).toBe(true)
  })

  it('counts each key on its own', () => {
    const l = createRateLimiter(1, HOUR)
    expect(l.limited('a', 0)).toBe(false)
    expect(l.limited('a', 0)).toBe(true)
    expect(l.limited('b', 0)).toBe(false)
  })

  it('starts a fresh window after an hour', () => {
    const l = createRateLimiter(2, HOUR)
    l.limited('k', 0); l.limited('k', 0)
    expect(l.limited('k', HOUR - 1)).toBe(true)
    expect(l.limited('k', HOUR)).toBe(false)
    expect(l.limited('k', HOUR)).toBe(false)
    expect(l.limited('k', HOUR)).toBe(true)
  })

  it('sweeps expired keys once the map is large', () => {
    const l = createRateLimiter(1, HOUR)
    for (let i = 0; i < 5001; i++) l.limited('old' + i, 0)
    expect(l.size()).toBe(5001)
    l.limited('fresh', HOUR + 1)
    expect(l.size()).toBe(1)
  })
})
