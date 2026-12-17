import { redirect } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { UserDropdown } from '@/components/auth/user-dropdown'
import { MobileNav } from '@/components/nav/mobile-nav'
import { AdminDropdown } from '@/components/admin/admin-dropdown'
import { MainNav } from '@/components/nav/main-nav'
import { Wordmark } from '@/components/brand/wordmark'

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  // Get user profile
  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, is_super_admin, deactivated_at')
    .eq('id', user.id)
    .single()

  // Backup deactivation check (defense in depth)
  if (profile?.deactivated_at) {
    redirect('/account-deactivated')
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="pad-binding" />
      <header className="border-b border-rule bg-paper">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex min-h-16 items-stretch justify-between gap-4">
            <div className="flex shrink-0 items-center gap-3 md:gap-8">
              <MobileNav isSuperAdmin={profile?.is_super_admin || false} />
              <Link href="/dashboard" aria-label="Dashboard" className="flex items-center">
                <Wordmark />
              </Link>
              <MainNav isSuperAdmin={profile?.is_super_admin || false}>{profile?.is_super_admin && <AdminDropdown />}</MainNav>
            </div>
            <div className="flex min-w-0 items-center">
              <UserDropdown
                displayName={profile?.display_name || null}
                email={user.email || ''}
                isSuperAdmin={profile?.is_super_admin || false}
              />
            </div>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {children}
      </main>
    </div>
  )
}
