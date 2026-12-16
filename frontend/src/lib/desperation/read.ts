/**
 * Complete reads: every row or an error, never a short or empty list that looks like an answer.
 */

/** Rows asked for per request. The API may hand back fewer; readAll keeps going until it has them all. */
const PAGE = 1000

interface PageResult<T> {
  data: T[] | null
  error: { message: string } | null
  count: number | null
}

/**
 * Read every row of a query, a page at a time. The API stops at 1,000 rows per request without
 * saying so, and a failed read comes back as `data: null`; scores worked out from either would be
 * wrong. `page` must select with `{ count: 'exact' }` and order by columns that are unique together,
 * so no page skips or repeats a row.
 */
export async function readAll<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>): Promise<T[]> {
  const rows: T[] = []
  for (;;) {
    const { data, error, count } = await page(rows.length, rows.length + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if (rows.length >= (count ?? 0)) return rows
    if (!data?.length) throw new Error(`incomplete read: ${rows.length} of ${count} rows`)
  }
}
