import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Only the service role may read an entry's edit token, so a read of gp_entries has to
 * name its columns: `*` is refused for everyone else. These files use the service role.
 */
const SERVICE_ROLE_FILES = [
  'app/pools/golf/[slug]/edit/[token]/page.tsx',
  'app/api/golf/update-public-entry/route.ts',
  'lib/golf/withdrawal.ts',
]
const SRC = path.resolve(__dirname, '../../..')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sourceFiles(full)
    return /\.tsx?$/.test(name) ? [full] : []
  })
}

const files = sourceFiles(SRC).map((full) => ({
  file: path.relative(SRC, full),
  text: readFileSync(full, 'utf8'),
}))
/** Each `.from('gp_entries')` call chain, up to the blank line that ends it */
const chains = files.flatMap(({ file, text }) =>
  text.split(/\.from\(['"]gp_entries['"]\)/).slice(1).map((rest) => ({ file, chain: rest.split(/\n\s*\n/)[0] }))
)

describe('reads of gp_entries', () => {
  it('finds the calls it checks', () => {
    expect(chains.length).toBeGreaterThan(10)
  })

  it('never select every column', () => {
    const bad = chains.filter(({ chain }) => /\.select\(\s*(\)|['"`]\s*\*)/.test(chain))
    expect(bad.map((c) => c.file)).toEqual([])
  })

  it('read the edit token only in service-role files', () => {
    const bad = chains.filter(({ file, chain }) => {
      const columns = chain.match(/\.select\(([^)]*)/)?.[1] ?? ''
      return /edit_token/.test(columns + (chain.match(/\.eq\(['"]edit_token/) ?? '')) && !SERVICE_ROLE_FILES.includes(file)
    })
    expect(bad.map((c) => c.file)).toEqual([])
  })

  it('the edit page and the update route use the service role', () => {
    for (const name of SERVICE_ROLE_FILES.slice(0, 2)) {
      const text = files.find((f) => f.file === name)?.text ?? ''
      expect(text).toContain('createAdminClient()')
      expect(text).not.toContain('NEXT_PUBLIC_SUPABASE_ANON_KEY')
    }
  })
})
