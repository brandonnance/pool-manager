/**
 * Client-side fetch helpers for requests that get no response at all.
 *
 * fetch() rejects with a TypeError ("Failed to fetch" in Chrome, "Load failed"
 * in Safari) when the request or its response is lost in transit: flaky Wi-Fi,
 * a VPN or office filter, a dropped connection. That's different from the
 * server answering with an error status, which comes back as a Response.
 */

/** True when the request got no response, as opposed to an abort or an app error. */
export function isNetworkError(e: unknown): boolean {
  return e instanceof TypeError
}

function isAbortError(e: unknown): boolean {
  return (e as Error | null)?.name === 'AbortError'
}

function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * fetch() that tries again after each delay when the request gets no response.
 * Any HTTP response, error statuses included, is returned as-is: the server answered.
 * Aborting the signal stops it at once, including mid-wait.
 */
export async function fetchWithRetry(
  input: string,
  init: RequestInit = {},
  delaysMs: number[] = [500, 1500]
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetch(input, init)
    } catch (e) {
      if (isAbortError(e) || attempt >= delaysMs.length) throw e
      await wait(delaysMs[attempt], init.signal)
    }
  }
}
