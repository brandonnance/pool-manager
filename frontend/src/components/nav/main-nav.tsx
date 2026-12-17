'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

const ORGS = { href: '/orgs', label: 'Organizations', match: (p: string) => p.startsWith('/orgs') }
const pools = (p: string) => p === '/dashboard' || p.startsWith('/pools')

/** The super admin's home page has every organization on it, so it is their one link. */
export const navLinks = (isSuperAdmin: boolean) => isSuperAdmin
  ? [{ href: '/dashboard', label: 'Home', match: (p: string) => pools(p) || ORGS.match(p) }]
  : [{ href: '/dashboard', label: 'Dashboard', match: pools }, ORGS]

/** Desktop masthead nav: the current page carries a ledger underline rule. */
export function MainNav({ isSuperAdmin, children }: { isSuperAdmin: boolean; children?: React.ReactNode }) {
  const pathname = usePathname()
  return (
    <nav aria-label="Main" className="hidden items-stretch gap-1 self-stretch md:flex">
      {navLinks(isSuperAdmin).map((link) => {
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
