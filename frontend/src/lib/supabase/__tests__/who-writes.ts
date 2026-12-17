/**
 * Notes who each write of a fake Supabase client was made for, the way `createAdminClient({ actor })`
 * is called: the person's id, or `site` when nobody was named (which the change history leaves out).
 */
import type { createAdminClient } from '../admin'

const WRITES = new Set(['insert', 'update', 'upsert', 'delete'])

export function whoWrites<T extends { from: (table: string) => object }>(fake: () => T) {
  const writes: string[] = []
  const clientFor = (options?: Parameters<typeof createAdminClient>[0]): T => {
    const admin = fake()
    return {
      ...admin,
      from: (table: string) => new Proxy(admin.from(table), {
        get(query, op, self) {
          if (typeof op === 'string' && WRITES.has(op)) writes.push(`${options?.actor ?? 'site'}: ${op} ${table}`)
          return Reflect.get(query, op, self)
        },
      }),
    }
  }
  return { writes, clientFor }
}
