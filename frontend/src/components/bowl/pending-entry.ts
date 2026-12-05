// The pending marker (see submit-view.ts): the normalized entry name of a try that has no
// definite answer yet, kept beside the draft under its own key. Storage failures are
// swallowed, like the draft's: without storage the warning just doesn't outlive a reload.

const keyOf = (slug: string) => `bowl-pending:${slug}`

export function readPending(slug: string): string | null {
  try {
    return window.localStorage.getItem(keyOf(slug))
  } catch {
    return null
  }
}

export function writePending(slug: string, normalizedEntryName: string): void {
  try {
    window.localStorage.setItem(keyOf(slug), normalizedEntryName)
  } catch {
    // storage refused; the sheet works without it
  }
}

export function clearPending(slug: string): void {
  try {
    window.localStorage.removeItem(keyOf(slug))
  } catch {
    // storage refused; the sheet works without it
  }
}
