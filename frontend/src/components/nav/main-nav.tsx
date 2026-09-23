'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

export const NAV_LINKS = [
  { href: '/dashboard', label: 'Dashboard', match: (p: string) => p === '/dashboard' || p.startsWith('/pools') },
  { href: '/orgs', label: 'Organizations', match: (p: string) => p.startsWith('/orgs') },
] as const

/** Desktop masthead nav: the current page carries a ledger underline rule. */
export function MainNav({ children }: { children?: React.ReactNode }) {
  const pathname = usePathname()
  return (
    <nav aria-label="Main" className="hidden items-stretch gap-1 self-stretch md:flex">
      {NAV_LINKS.map((link) => {
        const active = link.match(pathname)
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              '-mb-px flex items-center border-b-[3px] px-3 text-sm font-semibold transition-colors',
              active ? 'border-ledger text-ink' : 'border-transparent text-ink-muted hover:text-ink'
            )}
          >
            {link.label}
          </Link>
        )
      })}
      {children}
    </nav>
  )
}
