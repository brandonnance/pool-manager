// Best-effort per-instance throttle: a fixed window per key, with an injectable clock.

export interface RateLimiter {
  /** Counts this attempt; true when the key is over its limit. */
  limited(key: string, now?: number): boolean
  /** Number of keys currently held (expired ones included until swept). */
  size(): number
}

/** Past this many keys, a check first drops every expired window. */
const SWEEP_THRESHOLD = 5000

export function createRateLimiter(max: number, windowMs: number): RateLimiter {
  const hits = new Map<string, { count: number; resetAt: number }>()
  return {
    limited(key, now = Date.now()) {
      if (hits.size > SWEEP_THRESHOLD) {
        for (const [k, h] of hits) if (h.resetAt <= now) hits.delete(k)
      }
      const h = hits.get(key)
      if (!h || h.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + windowMs })
        return false
      }
      h.count++
      return h.count > max
    },
    size: () => hits.size,
  }
}
