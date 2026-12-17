import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC = join(__dirname, '../..')

/** A browser draws the list of a plain <select> its own way, so it never looks like the site. */
describe('dropdowns', () => {
  it('are the styled one (components/ui/select), never a plain <select>', () => {
    const plain = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx') && !f.includes('__tests__') && /<select[\s>]/.test(readFileSync(join(SRC, f), 'utf8')))
    expect(plain.map((f) => relative('.', f))).toEqual([])
  })
})
