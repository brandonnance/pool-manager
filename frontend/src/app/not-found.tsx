import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { BRAND_NAME, Wordmark } from '@/components/brand/wordmark'

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col bg-desk">
      <div className="pad-binding" />
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-md border border-rule bg-paper px-6 py-8 text-center shadow-sheet sm:px-8">
          <div className="flex justify-center border-b-4 border-double border-ink pb-5">
            <Wordmark />
          </div>
          <h1 className="mt-6 font-display text-4xl leading-none">That page isn&apos;t on the sheet</h1>
          <p className="mt-3 text-ink-muted">
            If you tapped a link from a text or email, it may have been cut off. The front page can email your links again, or ask whoever runs your pool.
          </p>
          <Button asChild className="mt-6 w-full">
            <Link href="/">Go to {BRAND_NAME}</Link>
          </Button>
        </div>
      </main>
    </div>
  )
}
