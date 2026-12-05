// Best-effort per-instance throttle: a fixed window per key, with an injectable clock.

export interface RateLimiter {
  /** Counts this attempt; true when the key is over its limit. */
  limited(key: string, now?: number): boolean
}

export function createRateLimiter(max: number, windowMs: number): RateLimiter {
  const hits = new Map<string, { count: number; resetAt: number }>()
  return {
    limited(key, now = Date.now()) {
      const h = hits.get(key)
      if (!h || h.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + windowMs })
        return false
      }
      h.count++
      return h.count > max
    },
  }
}
