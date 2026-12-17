/**
 * Moving a pool to another organization: where it can go, and who runs it there. An organization's admins
 * run every pool in it without being on the pool's list, so a move takes it from some and gives it to
 * others; its commissioners keep it. Pure, client-safe.
 */

export interface MoveRows {
  orgs: Array<{ id: string; name: string }>
  /** The admins of every organization */
  admins: Array<{ org_id: string; user_id: string }>
  /** The pool's own approved commissioners */
  commissioners: string[]
  /** Display names by user id */
  names: Record<string, string | null | undefined>
}

export interface MoveTarget {
  id: string
  name: string
  /** Will run the pool, and do not today */
  starts: string[]
  /** Run it today, and will not unless they are kept as commissioners */
  stops: Array<{ userId: string; name: string }>
}

/** The super admin is in neither list: they run every pool wherever it is. */
export function moveTargets({ orgs, admins, commissioners, names }: MoveRows, fromOrgId: string, superAdminId: string): MoveTarget[] {
  const running = (orgId: string) => new Set([...admins.filter((a) => a.org_id === orgId).map((a) => a.user_id), ...commissioners])
  const name = (id: string) => names[id]?.trim() || 'No name given'
  const now = running(fromOrgId)
  return orgs.filter((o) => o.id !== fromOrgId).map((o) => {
    const then = running(o.id)
    return {
      id: o.id,
      name: o.name,
      starts: [...then].filter((id) => !now.has(id) && id !== superAdminId).map(name).sort(),
      stops: [...now].filter((id) => !then.has(id) && id !== superAdminId)
        .map((id) => ({ userId: id, name: name(id) })).sort((a, b) => a.name.localeCompare(b.name)),
    }
  }).sort((a, b) => a.name.localeCompare(b.name))
}
