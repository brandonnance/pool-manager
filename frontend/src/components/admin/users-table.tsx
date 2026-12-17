'use client'

import { ColumnDef } from '@tanstack/react-table'
import { LocalTime } from '@/components/local-time'
import { Badge } from '@/components/ui/badge'
import { UserActions } from '@/components/admin/user-actions'
import { DataTable } from '@/components/ui/data-table'

interface UserRow {
  id: string
  display_name: string | null
  email: string | null
  is_super_admin: boolean | null
  deactivated_at: string | null
  created_at: string | null
}

interface UsersTableProps {
  users: UserRow[]
  orgCountMap: Record<string, number>
  /** Why each account that has to stay does, by user id; null when that could not be read */
  kept: Record<string, string> | null
  currentUserId: string
}

export function UsersTable({ users, orgCountMap, kept, currentUserId }: UsersTableProps) {
  const keptFor = (id: string) => (kept ? kept[id] ?? null : undefined)
  const columns: ColumnDef<UserRow>[] = [
    {
      id: 'person',
      header: 'User',
      // Name first, so the column sorts by name; the email is here for the search box
      accessorFn: (row) => `${row.display_name ?? ''} ${row.email ?? ''}`,
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.original.display_name || 'No name'}</div>
          <div className="text-sm text-muted-foreground font-mono">{row.original.id.slice(0, 8)}...</div>
        </div>
      ),
    },
    {
      accessorKey: 'email',
      header: 'Email',
      cell: ({ row }) => (
        <span className="text-sm">{row.original.email || '-'}</span>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      accessorFn: (row) => row.deactivated_at ? 'Deactivated' : 'Active',
      cell: ({ row }) =>
        row.original.deactivated_at ? (
          <Badge variant="destructive">Deactivated</Badge>
        ) : (
          <Badge variant="default" className="bg-ledger">Active</Badge>
        ),
    },
    {
      id: 'role',
      header: 'Role',
      accessorFn: (row) => row.is_super_admin ? 'Super Admin' : 'User',
      cell: ({ row }) =>
        row.original.is_super_admin ? (
          <Badge variant="secondary">Super Admin</Badge>
        ) : (
          <span className="text-muted-foreground">User</span>
        ),
    },
    {
      id: 'orgs',
      header: 'Orgs',
      accessorFn: (row) => orgCountMap[row.id] || 0,
      cell: ({ row }) => (
        <span className="text-muted-foreground">{orgCountMap[row.original.id] || 0}</span>
      ),
    },
    {
      accessorKey: 'created_at',
      header: 'Joined',
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">
          {row.original.created_at ? <LocalTime at={row.original.created_at} as="date" /> : '-'}
        </span>
      ),
    },
    {
      id: 'actions',
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      cell: ({ row }) => (
        <div className="text-right">
          <UserActions
            userId={row.original.id}
            userName={row.original.display_name || 'No name'}
            email={row.original.email}
            kept={keptFor(row.original.id)}
            isDeactivated={!!row.original.deactivated_at}
            isSuperAdmin={!!row.original.is_super_admin}
            isCurrentUser={row.original.id === currentUserId}
          />
        </div>
      ),
    },
  ]

  return (
    <DataTable
      columns={columns}
      data={users}
      searchPlaceholder="Search by name or email"
      searchColumn="person"
      emptyMessage="No users found"
      tableFrom="lg"
      mobileCard={(user) => (
        <div className="border rounded-lg p-4 space-y-3">
          <div className="flex justify-between items-start gap-3">
            <div className="min-w-0">
              <div className="break-words font-medium">{user.display_name || 'No name'}</div>
              <div className="break-words text-sm text-muted-foreground">{user.email || '-'}</div>
            </div>
            <div className="flex shrink-0 flex-col gap-1 items-end">
              {user.deactivated_at ? (
                <Badge variant="destructive">Deactivated</Badge>
              ) : (
                <Badge variant="default" className="bg-ledger">Active</Badge>
              )}
              {user.is_super_admin && (
                <Badge variant="secondary">Super Admin</Badge>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>{orgCountMap[user.id] || 0} {orgCountMap[user.id] === 1 ? 'org' : 'orgs'}</span>
            <span>Joined {user.created_at ? <LocalTime at={user.created_at} as="date" /> : '-'}</span>
          </div>
          <div className="pt-2 border-t">
            <UserActions
              userId={user.id}
              userName={user.display_name || 'No name'}
              email={user.email}
              kept={keptFor(user.id)}
              isDeactivated={!!user.deactivated_at}
              isSuperAdmin={!!user.is_super_admin}
              isCurrentUser={user.id === currentUserId}
            />
          </div>
        </div>
      )}
    />
  )
}
