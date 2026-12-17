/**
 * @fileoverview The front page
 * @route /
 * @auth Public; someone signed in goes to their dashboard
 * @layout Auth layout (centered card with the brand wordmark)
 *
 * Most people who type the site's address, or tap it at the foot of an email, are players looking
 * for their picks, and players have no account. So they come first and sign-in second. It names no
 * pool: a pool is found by its link.
 */
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { PlayersStartHere } from '@/components/links/players-start-here'
import { Button } from '@/components/ui/button'
import { DEFAULT_SHARE_IMAGE, shareMetadata } from '@/lib/share-metadata'
import { createClient } from '@/lib/supabase/server'

export const metadata = shareMetadata({
  title: "Squares, pick'em, and bracket pools",
  description: 'Already entered? Get the private links to your picks by email. Running a pool? Sign in.',
  image: DEFAULT_SHARE_IMAGE,
})

export default async function Home() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (user) redirect('/dashboard')

  return (
    <div className="mt-8 space-y-8">
      <PlayersStartHere as="h1" />
      <section className="space-y-4 border-t border-rule pt-6">
        <h2 className="text-lg font-bold">Running a pool?</h2>
        <Button asChild variant="outline" className="w-full">
          <Link href="/login">Sign in</Link>
        </Button>
        <p className="text-center text-sm text-ink-muted">
          First time running one?{' '}
          <Link href="/signup" className="font-medium text-primary hover:text-primary/80">Create an account</Link>
        </p>
      </section>
    </div>
  )
}
