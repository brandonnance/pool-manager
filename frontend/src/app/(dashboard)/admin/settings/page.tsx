/**
 * @fileoverview Super Admin site settings page
 * @route /admin/settings
 * @auth Super Admin only (profiles.is_super_admin = true)
 * @layout Dashboard layout with admin navigation
 *
 * @description
 * Which pool types can be created, for every organization. Stored in site_settings under
 * 'enabled_pool_types' and read by the create-pool dialog.
 */
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { poolTypesFrom } from '@/lib/site-settings'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PoolTypesSettings } from '@/components/admin/pool-types-settings'

export default async function AdminSettingsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  // Verify super admin access
  const { data: profile } = await supabase
    .from('profiles')
    .select('is_super_admin')
    .eq('id', user.id)
    .single()

  if (!profile?.is_super_admin) {
    redirect('/dashboard')
  }

  const { data: setting } = await supabase
    .from('site_settings')
    .select('value')
    .eq('key', 'enabled_pool_types')
    .maybeSingle()

  return (
    <div className="space-y-6">
      <div className="border-b border-rule pb-4">
        <h1 className="font-display text-5xl leading-none">Site settings</h1>
        <p className="mt-2 text-sm text-ink-muted">These apply to every organization. Only a super admin can see this page.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pool types</CardTitle>
          <CardDescription>
            Which types can be picked when someone creates a pool. Turning one off leaves its existing pools alone.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PoolTypesSettings initialPoolTypes={poolTypesFrom(setting?.value)} />
        </CardContent>
      </Card>
    </div>
  )
}
