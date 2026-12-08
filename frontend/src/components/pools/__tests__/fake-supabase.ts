// A recording Supabase client for the create/delete tests: no network. Every `from(table)` chain is
// logged as `table:op.filter(args)...` (a `.select()` that follows a delete is left out of the log,
// since it only asks for the deleted rows back). `results` overrides the answer for one chain by its
// first operation, e.g. `'sq_games:delete'`; anything else gets the defaults below.
import { vi } from 'vitest'

type Result = { data: unknown; error: { message: string } | null }

export function makeFakeSupabase(results: Record<string, Result> = {}, tables: Record<string, unknown> = {}) {
  const calls: string[] = []

  const defaultResult = (table: string, first: string, selectedAfterDelete: boolean): Result => {
    if (table === 'profiles') return { data: { is_super_admin: true }, error: null }
    if (table === 'org_memberships' && first === 'select') return { data: { role: 'admin' }, error: null }
    if (table in tables && first === 'select') return { data: tables[table], error: null }
    if (first === 'delete') return { data: selectedAfterDelete ? [{ id: 'row' }] : null, error: null }
    if (first === 'insert') return { data: { id: `${table}-new` }, error: null }
    return { data: [], error: null }
  }

  const from = vi.fn((table: string) => {
    const ops: string[] = []
    let selectedAfterDelete = false
    const builder: Record<string, unknown> = {}
    const add = (name: string) => (...args: unknown[]) => {
      if (name === 'select' && ops[0] === 'delete') {
        selectedAfterDelete = true
      } else {
        ops.push(args.length ? `${name}(${args.map(a => JSON.stringify(a)).join(',')})` : name)
      }
      return builder
    }
    for (const name of ['select', 'insert', 'delete', 'update', 'eq', 'in', 'single']) {
      builder[name] = add(name)
    }
    builder.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) => {
      const first = ops[0]?.split('(')[0] ?? 'select'
      calls.push(`${table}:${ops.join('.')}`)
      const key = `${table}:${first}`
      const result = results[key] ?? defaultResult(table, first, selectedAfterDelete)
      return Promise.resolve(result).then(resolve, reject)
    }
    return builder
  })

  const client = {
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'user-1' } } }) },
    from,
  }
  return { client, calls }
}
