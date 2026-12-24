import '@testing-library/jest-dom'
import { configure } from '@testing-library/react'

// findBy and waitFor give up after a second by default; the machine that tests a deploy can be slower
configure({ asyncUtilTimeout: 5_000 })

// The styled dropdown asks for these, and jsdom has neither. A few screen tests run with no browser at all.
if (typeof Element !== 'undefined') {
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.scrollIntoView ??= () => {}
}
