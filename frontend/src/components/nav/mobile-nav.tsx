'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Menu } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Wordmark } from '@/components/brand/wordmark'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'

interface MobileNavProps {
  isSuperAdmin: boolean
}

export function MobileNav({ isSuperAdmin }: MobileNavProps) {
  const [open, setOpen] = useState(false)

  const handleLinkClick = () => {
    setOpen(false)
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="-ml-2 text-ink md:hidden"
        >
          <Menu className="size-6" />
          <span className="sr-only">Open menu</span>
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-[280px] border-rule bg-paper text-ink">
        <div className="pad-binding -mx-0" />
        <SheetHeader className="border-b-4 border-double border-ink">
          <SheetTitle>
            <Wordmark />
          </SheetTitle>
        </SheetHeader>
        <nav className="flex flex-col gap-1 mt-6">
          <Link
            href="/dashboard"
            onClick={handleLinkClick}
            className="flex min-h-11 items-center rounded-md px-4 text-base font-semibold text-ink transition-colors hover:bg-paper-shade"
          >
            Dashboard
          </Link>
          <Link
            href="/orgs"
            onClick={handleLinkClick}
            className="flex min-h-11 items-center rounded-md px-4 text-base font-semibold text-ink transition-colors hover:bg-paper-shade"
          >
            Organizations
          </Link>
          {isSuperAdmin && (
            <>
              <div className="mt-4 mb-2 px-4 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                Admin
              </div>
              <Link
                href="/admin/users"
                onClick={handleLinkClick}
                className="flex min-h-11 items-center rounded-md px-4 text-base font-semibold text-ink transition-colors hover:bg-paper-shade"
              >
                Users
              </Link>
              <Link
                href="/admin/settings"
                onClick={handleLinkClick}
                className="flex min-h-11 items-center rounded-md px-4 text-base font-semibold text-ink transition-colors hover:bg-paper-shade"
              >
                Site Settings
              </Link>
            </>
          )}
        </nav>
      </SheetContent>
    </Sheet>
  )
}
