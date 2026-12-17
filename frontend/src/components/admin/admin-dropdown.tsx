'use client'

import Link from 'next/link'
import { ChevronDown, History, Users, Settings } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export function AdminDropdown() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="-mb-px flex items-center gap-1 border-b-[3px] border-transparent px-3 text-sm font-semibold text-ink-muted transition-colors hover:text-ink">
        Admin
        <ChevronDown className="h-4 w-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        <DropdownMenuItem asChild>
          <Link href="/admin/users" className="cursor-pointer flex items-center">
            <Users className="mr-2 h-4 w-4" />
            Users
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/admin/history" className="cursor-pointer flex items-center">
            <History className="mr-2 h-4 w-4" />
            Change history
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/admin/settings" className="cursor-pointer flex items-center">
            <Settings className="mr-2 h-4 w-4" />
            Site Settings
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
