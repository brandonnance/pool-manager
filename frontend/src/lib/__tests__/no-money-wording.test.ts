import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'

/**
 * The site never mentions money: no amounts, no fees, no "pays". Verified is the only word for a
 * commissioner's own mark. This reads every piece of text the source can show (page text, labels,
 * messages, email copy) and names the file and line of any money word.
 */
const MONEY = /\b(pay(s|ing|ment|ments|out|outs)?|paid|money|cash|fees?|dues|prizes?|jackpot|winnings|wagers?|bets?|betting|buy-?ins?|venmo|paypal)\b|\$\d/i

const SRC = join(__dirname, '../..')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(path)
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
  })
}

/** Text a person could read. A plain string counts only when it starts like a sentence, which leaves out column names and keys. */
function moneyWordsIn(path: string, source = readFileSync(path, 'utf8')): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const found: string[] = []
  const check = (node: ts.Node, text: string) => {
    if (!MONEY.test(text)) return
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file))
    found.push(`${relative(SRC, path)}:${line + 1} ${text.replace(/\s+/g, ' ').trim().slice(0, 100)}`)
  }
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) check(node, node.text)
    else if (ts.isStringLiteralLike(node) && (/^[A-Z$]/.test(node.text) || ts.isJsxAttribute(node.parent))) check(node, node.text)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

describe('money wording', () => {
  it('finds it in page text, labels and messages, and not in column names', () => {
    const sample = `const a = <p title="The fee">Pays halftime</p>; const b = 'Payment due'; const c = \`\${x} prize\`; const d = 'id, payout, name'; db.from('x').select('total_payout')`
    expect(moneyWordsIn(join(SRC, 'sample.tsx'), sample)).toHaveLength(4)
  })

  it('appears nowhere on the site', () => {
    expect(sourceFiles(SRC).flatMap((path) => moneyWordsIn(path))).toEqual([])
  })
})
