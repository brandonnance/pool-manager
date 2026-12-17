/** The address of the history, narrowed. Ids only: a name never goes in an address. */
export function historyHref({ poolId, personId, page }: { poolId?: string; personId?: string; page?: number }): string {
  const query = new URLSearchParams()
  if (poolId) query.set('pool', poolId)
  if (personId) query.set('person', personId)
  if (page && page > 1) query.set('page', String(page))
  return query.size > 0 ? `/admin/history?${query}` : '/admin/history'
}
