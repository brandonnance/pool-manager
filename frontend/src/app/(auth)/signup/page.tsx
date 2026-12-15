/**
 * @fileoverview Signup page
 * @route /signup
 * @auth Public (unauthenticated users only)
 * @layout Auth layout (centered card with the brand wordmark)
 *
 * @description
 * New user registration page with email/password signup.
 * Creates a Supabase auth user and corresponding profile.
 * Redirects authenticated users to dashboard.
 *
 * @features
 * - Email/password registration form
 * - Display name input
 * - Password confirmation
 * - Error handling with validation messages
 * - "Already have an account?" link to login
 * - Redirect preservation (for join links, etc.)
 *
 * @components
 * - SignupForm: Client component with form logic and Supabase auth
 */
import { Suspense } from 'react'
import { SignupForm } from '@/components/auth/signup-form'
import { DEFAULT_SHARE_IMAGE, shareMetadata } from '@/lib/share-metadata'
import { BRAND_NAME } from '@/components/brand/wordmark'

export const metadata = shareMetadata({
  title: `Create your ${BRAND_NAME} account`,
  tabTitle: 'Create an account',
  description: "Make an account to join your group's pools.",
  image: DEFAULT_SHARE_IMAGE,
})

/**
 * Signup page - wraps SignupForm in Suspense for searchParams access
 */
export default function SignupPage() {
  return (
    <Suspense fallback={<div className="mt-8 text-center text-ink-muted">Loading…</div>}>
      <SignupForm />
    </Suspense>
  )
}
