/**
 * @fileoverview Login page
 * @route /login
 * @auth Public (unauthenticated users only)
 * @layout Auth layout (centered card with the brand wordmark)
 *
 * @description
 * User authentication page with email/password login.
 * Redirects authenticated users to dashboard.
 * Supports redirect parameter for post-login navigation (e.g., join links).
 *
 * @features
 * - Email/password login form
 * - Error handling with user-friendly messages
 * - "Forgot password" link
 * - "Sign up" link for new users
 * - Redirect preservation (for join links, etc.)
 *
 * @components
 * - LoginForm: Client component with form logic and Supabase auth
 */
import { Suspense } from 'react'
import { LoginForm } from '@/components/auth/login-form'
import { DEFAULT_SHARE_IMAGE, shareMetadata } from '@/lib/share-metadata'
import { BRAND_NAME } from '@/components/brand/wordmark'

// Also the preview for any link behind sign-in: a preview crawler is signed out.
export const metadata = shareMetadata({
  title: `Sign in to ${BRAND_NAME}`,
  tabTitle: 'Sign in',
  description: 'Sign in to see your pools, picks and standings.',
  image: DEFAULT_SHARE_IMAGE,
})

/**
 * Login page - wraps LoginForm in Suspense for searchParams access
 */
export default function LoginPage() {
  return (
    <Suspense fallback={<div className="mt-8 text-center text-ink-muted">Loading…</div>}>
      <LoginForm />
    </Suspense>
  )
}
