import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// Words for screen readers (`sr-only`) are positioned absolutely. Unless the box that scrolls
// sideways is what they are positioned in, it does not clip them, and the whole leaderboard
// becomes wider than a phone.
it('every box on the leaderboard that scrolls sideways holds its own hidden words', () => {
  const dir = 'src/components/bowl/board'
  const boxes = readdirSync(dir)
    .filter((f) => f.endsWith('.tsx'))
    .flatMap((f) => readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter((l) => /className=.*\boverflow-(x-)?auto\b/.test(l)).map((l) => `${f}: ${l.trim()}`))
  expect(boxes.length).toBeGreaterThanOrEqual(3)
  expect(boxes.filter((b) => !/\brelative\b/.test(b))).toEqual([])
})
